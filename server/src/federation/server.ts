// The core's side of the link: nodes connect here (FEDERATION_PORT), prove who they are with their
// certificate (mutual TLS, ML-DSA-65), and say hello. A node seen for the first time is pending until an
// admin approves it; active nodes become backends (backend.ts), asked alongside the core's own database.
//
// A node that is active but not connected, too slow, or failing makes the queries that go to it fail
// with a 503 (docs/distributed.md). Routing only the queries that need a node to it comes next (step 3).

import { randomBytes } from "node:crypto";
import tls from "node:tls";
import { FEDERATION_PORT, NODE_TIMEOUT_MS, PUBLIC_URL } from "../config.ts";
import { sql } from "../db.ts";
import { clearCache } from "../cache.ts";
import { HttpError } from "../http.ts";
import { loadCountries } from "../geocode.ts";
import { setRemotes, type Backend } from "../backend.ts";
import type { Hit, ReverseParts } from "../node/queries.ts";
import { Link } from "./link.ts";
import { checkPostQuantum, fingerprint, ownIdentity, pem } from "./pki.ts";
import { HELLO_MS, PING_MS, PQ_TLS, PROTOCOL, type Hello, type NodeStatus, type Operation, type Operations } from "./protocol.ts";

/** The longest answer accepted from a node (thousands of results, with their names in every language). */
const MAX_ANSWER = 64 * 1024 * 1024;
/** First-time nodes waiting for approval: beyond this many, new ones are refused. */
const MAX_PENDING = 20;

export type NodeRow = {
  id: string;
  name: string;
  fingerprint: string;
  kind: "own" | "public";
  status: NodeStatus | "revoked";
  contact: string;
  version: string;
  protocol: number;
  capacity: Hello["capacity"] | Record<string, never>;
  regions: Hello["regions"];
  address: string;
  createdAt: Date;
  approvedAt: Date | null;
  approvedBy: string | null;
  lastSeenAt: Date | null;
};

const COLUMNS = sql`id, name, fingerprint, kind, status, contact, version, protocol, capacity, regions, address, created_at, approved_at, approved_by, last_seen_at`;

interface Connection {
  link: Link;
  hello: Hello;
  status: NodeStatus;
  since: Date;
}

/** Nodes connected now, by id. */
const connected = new Map<string, Connection>();
/** Active nodes (connected or not), by id: their names. */
let active = new Map<string, string>();
let coreFingerprint: string | null = null;

async function loadActive() {
  const rows = await sql<{ id: string; name: string }[]>`SELECT id, name FROM nodes WHERE status = 'active' ORDER BY created_at`;
  active = new Map(rows.map((r) => [r.id, r.name]));
}

/** Country names a node knows and the core doesn't (labels). The core's own names win. */
async function adoptCountries(countries: Hello["countries"]) {
  const ok = countries.filter((c) => typeof c?.code === "string" && /^[a-z]{2,3}$/.test(c.code) && c.names && typeof c.names === "object");
  if (!ok.length) return;
  await sql`
    INSERT INTO countries (code, names)
    SELECT code, names FROM jsonb_to_recordset(${sql.json(ok as never)}) AS c(code text, names jsonb)
    ON CONFLICT (code) DO NOTHING`;
  await loadCountries();
}

// ---------- Asking a node ----------

const unavailable = (id: string, why: string) => {
  console.warn(`Node ${active.get(id) ?? id} (${id}): ${why}`);
  return new HttpError(503, "A server holding part of the data isn't answering: try again shortly");
};

const isHits = (v: unknown): v is Hit[] => Array.isArray(v) && v.every((h) => h && typeof h === "object" && !Array.isArray(h));

function remote(id: string): Backend {
  async function ask<O extends Operation>(op: O, body: Operations[O][0]): Promise<Operations[O][1]> {
    const c = connected.get(id);
    if (!c || c.status !== "active") throw unavailable(id, "not connected");
    try {
      return await c.link.request<Operations[O][1]>(op, body, NODE_TIMEOUT_MS);
    } catch (e) {
      throw unavailable(id, e instanceof Error ? e.message : String(e));
    }
  }
  const hits = async (p: Promise<unknown>) => {
    const v = await p;
    if (!isHits(v)) throw unavailable(id, "answered something that isn't a list of results");
    return v;
  };
  return {
    id,
    exact: (q) => hits(ask("exact", q)),
    houses: (q) => hits(ask("houses", q)),
    fuzzy: (q) => hits(ask("fuzzy", q)),
    reverse: async (q) => {
      const v = (await ask("reverse", q)) as ReverseParts;
      if (!v || ![v.houses, v.pois, v.streets, v.areas].every(isHits)) throw unavailable(id, "answered something that isn't a reverse answer");
      return v;
    },
  };
}

// ---------- Accepting nodes ----------

function readHello(link: Link): Promise<Hello> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("no hello")), HELLO_MS);
    link.onMessage = (m) => {
      clearTimeout(timer);
      if (m.t !== "hello") reject(new Error(`expected a hello, got ${m.t}`));
      else resolve(m as unknown as Hello);
    };
    link.onClose = () => reject(new Error("closed before its hello"));
  });
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

/** The parts of a hello the core keeps, checked (a node is someone else's program). */
function cleanHello(h: Hello): Hello {
  const regions = Array.isArray(h.regions) ? h.regions.slice(0, 1000) : [];
  return {
    t: "hello",
    protocol: h.protocol,
    version: text(h.version, 40),
    name: text(h.name, 64) || "node",
    contact: text(h.contact, 200),
    capacity: { cpus: count(h.capacity?.cpus), memoryBytes: count(h.capacity?.memoryBytes), databaseBytes: count(h.capacity?.databaseBytes) },
    regions: regions
      .filter((r) => r && typeof r.id === "string")
      .map((r) => ({
        id: text(r.id, 100),
        name: text(r.name, 100),
        dumpDate: text(r.dumpDate, 40) || null,
        importedAt: text(r.importedAt, 40) || null,
        features: count(r.features),
        addresses: count(r.addresses),
        countries: Array.isArray(r.countries) ? r.countries.filter((c) => typeof c === "string").slice(0, 300).map((c) => c.slice(0, 3)) : [],
      })),
    countries: Array.isArray(h.countries) ? h.countries.slice(0, 400) : [],
  };
}

async function accept(socket: tls.TLSSocket) {
  const peer = socket.getPeerX509Certificate();
  if (!peer) {
    socket.destroy();
    return;
  }
  const certificate = Buffer.from(peer.raw);
  const fp = fingerprint(certificate);
  const link = new Link(socket, MAX_ANSWER);
  const refuse = (reason: string) => {
    link.send({ t: "refused", reason });
    socket.end();
    setTimeout(() => link.close(), 1000).unref();
  };
  let hello: Hello;
  try {
    hello = await readHello(link);
  } catch {
    link.close();
    return;
  }
  if (hello.protocol !== PROTOCOL) return refuse(`This core speaks protocol ${PROTOCOL}, the node ${hello.protocol}: update the node`);
  hello = cleanHello(hello);

  let [row] = await sql<NodeRow[]>`SELECT ${COLUMNS} FROM nodes WHERE fingerprint = ${fp}`;
  if (row?.status === "revoked") return refuse("This node was revoked");
  if (!row) {
    const [{ pending }] = await sql<{ pending: number }[]>`SELECT count(*)::int AS pending FROM nodes WHERE status = 'pending'`;
    if (pending >= MAX_PENDING) return refuse("Too many nodes are waiting for approval: try again later");
    [row] = await sql<NodeRow[]>`
      INSERT INTO nodes (id, name, fingerprint, certificate) VALUES (${`n_${randomBytes(5).toString("hex")}`}, ${hello.name}, ${fp}, ${certificate})
      RETURNING ${COLUMNS}`;
    console.log(`New node "${hello.name}" (${row.id}) from ${socket.remoteAddress}, waiting for approval`);
  }
  if (link.closed) return;
  const id = row.id;
  await sql`
    UPDATE nodes SET name = ${hello.name}, contact = ${hello.contact}, version = ${hello.version}, protocol = ${hello.protocol},
      capacity = ${sql.json(hello.capacity as never)}, regions = ${sql.json(hello.regions as never)}, address = ${socket.remoteAddress ?? ""}, last_seen_at = now()
    WHERE id = ${id}`;

  connected.get(id)?.link.close();
  const status = row.status as NodeStatus;
  const connection: Connection = { link, hello, status, since: new Date() };
  connected.set(id, connection);
  link.onMessage = () => {};
  link.onClose = () => {
    if (connected.get(id) !== connection) return;
    connected.delete(id);
    void sql`UPDATE nodes SET last_seen_at = now() WHERE id = ${id}`.catch(() => {});
    if (connection.status === "active") {
      console.warn(`Node "${hello.name}" (${id}) disconnected`);
      clearCache();
    }
  };
  link.send({ t: "welcome", status, id });
  if (status === "active") {
    console.log(`Node "${hello.name}" (${id}) connected: ${hello.regions.map((r) => r.id).join(", ") || "no regions"}`);
    await adoptCountries(hello.countries);
    clearCache();
  }
}

/** Starts listening for nodes; returns this core's fingerprint, which nodes pin. */
export async function startFederation(): Promise<string> {
  checkPostQuantum();
  const me = await ownIdentity(`GeoPol core ${new URL(PUBLIC_URL).host}`);
  coreFingerprint = me.fingerprint;
  await loadActive();
  setRemotes(() => [...active.keys()].map(remote));
  const server = tls.createServer({ ...PQ_TLS, key: me.key, cert: pem(me.certificate), requestCert: true, rejectUnauthorized: false }, (socket) => {
    accept(socket).catch((e) => {
      console.warn("A node's connection failed:", e);
      socket.destroy();
    });
  });
  // Handshakes that fail (no ML-KEM, no certificate, a port scan) aren't worth a log line each.
  server.on("tlsClientError", () => {});
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(FEDERATION_PORT!, () => resolve()));
  setInterval(() => {
    for (const c of connected.values()) c.link.send({ t: "ping" });
  }, PING_MS).unref();
  return me.fingerprint;
}

// ---------- The dashboard's view ----------

export async function listNodes() {
  const rows = await sql<NodeRow[]>`SELECT ${COLUMNS} FROM nodes ORDER BY created_at`;
  return {
    enabled: FEDERATION_PORT !== null,
    port: FEDERATION_PORT,
    fingerprint: coreFingerprint,
    nodes: rows.map((r) => ({ ...r, connected: connected.has(r.id), connectedSince: connected.get(r.id)?.since ?? null })),
  };
}

export async function updateNode(id: string, changes: { status?: NodeRow["status"]; kind?: NodeRow["kind"] }, by: string) {
  const [row] = await sql<NodeRow[]>`SELECT ${COLUMNS} FROM nodes WHERE id = ${id}`;
  if (!row) throw new HttpError(404, "No such node");
  const status = changes.status ?? row.status;
  await sql`
    UPDATE nodes SET status = ${status}, kind = ${changes.kind ?? row.kind},
      approved_at = ${status === "active" && row.status !== "active" ? sql`now()` : sql`approved_at`},
      approved_by = ${status === "active" && row.status !== "active" ? by : row.approvedBy}
    WHERE id = ${id}`;
  await loadActive();
  const c = connected.get(id);
  if (c && status !== c.status) {
    if (status === "revoked") {
      c.link.send({ t: "refused", reason: "This node was revoked" });
      c.link.close();
    } else {
      c.status = status;
      c.link.send({ t: "welcome", status, id });
      if (status === "active") await adoptCountries(c.hello.countries);
    }
  }
  clearCache();
}

export async function deleteNode(id: string) {
  connected.get(id)?.link.close();
  await sql`DELETE FROM nodes WHERE id = ${id}`;
  await loadActive();
  clearCache();
}

/** How many active nodes are connected now. */
export const activeConnections = () => [...connected.values()].filter((c) => c.status === "active").length;
