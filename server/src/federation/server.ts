// The core's side of the link: nodes connect here (FEDERATION_PORT), prove who they are with their
// certificate (mutual TLS, ML-DSA-65), and say hello. A node seen for the first time is pending until an
// admin approves it; active nodes are holders of the regions they report (routing.ts), asked about
// those regions alongside the core's own database. Every minute the core asks connected nodes what they
// hold again (a region imported or removed meanwhile).
//
// An active node that isn't connected, is too slow or fails: its regions go to another holder, or the
// queries needing them get a 503 (docs/distributed.md).

import { randomBytes } from "node:crypto";
import tls from "node:tls";
import { FEDERATION_ADDRESS, FEDERATION_PORT, NODE_TIMEOUT_MS, PUBLIC_URL } from "../config.ts";
import { sql } from "../db.ts";
import { clearCache } from "../cache.ts";
import { HttpError } from "../http.ts";
import { loadCountries } from "../geocode.ts";
import { NodeUnavailable, type Backend } from "../backend.ts";
import { dropHolder, setHolder, type Holder } from "../routing.ts";
import { settings } from "../settings.ts";
import { useInvite } from "./invites.ts";
import type { Hit, ReverseParts } from "../node/queries.ts";
import { Link } from "./link.ts";
import { checkPostQuantum, fingerprint, ownIdentity, pem } from "./pki.ts";
import {
  HELLO_MS,
  PING_MS,
  PQ_TLS,
  PROTOCOL,
  type HeldRegion,
  type Hello,
  type Holdings,
  type JobReport,
  type NodeStatus,
  type Operation,
  type Operations,
} from "./protocol.ts";

/**
 * What nodes say about the imports the core sent them (import/jobs.ts listens): a report as an import
 * goes, and the latest ones when an active node connects (some may have ended while it was away).
 */
export const jobEvents = {
  report: (_node: string, _r: JobReport) => {},
  connected: (_node: string, _recent: JobReport[]) => {},
};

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
  disabledRegions: string[];
  inviteId: string | null;
};

const COLUMNS = sql`id, name, fingerprint, kind, status, contact, version, protocol, capacity, regions, address, created_at, approved_at, approved_by, last_seen_at, disabled_regions, invite_id`;

/** Active nodes run by someone else (kind public). */
let community = new Set<string>();

/** Whether answers may come from someone else's server: a community node is active and connected. */
export const communityAnswers = () => [...community].some((id) => connected.get(id)?.status === "active");

/** Regions an admin chose not to take from a node, by node (Nodes page). */
let disabled = new Map<string, Set<string>>();

/** Makes a node the holder of the regions it reports, but those an admin turned off. */
const serve = (id: string, name: string, regions: HeldRegion[]) =>
  setHolder(holder(id, name), regions.filter((r) => !disabled.get(id)?.has(r.id)));

/** New nodes (not known yet) per address in the last hour: beyond NEW_PER_HOUR, refused. */
const newcomers = new Map<string, number[]>();
const NEW_PER_HOUR = 10;

function tooManyNewcomers(address: string) {
  const now = Date.now();
  const recent = (newcomers.get(address) ?? []).filter((t) => t > now - 3_600_000);
  recent.push(now);
  newcomers.set(address, recent);
  if (newcomers.size > 10_000) for (const [a, times] of newcomers) if (times.every((t) => t <= now - 3_600_000)) newcomers.delete(a);
  return recent.length > NEW_PER_HOUR;
}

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
/** Each node's recent answer time, in ms (a moving average). */
const latency = new Map<string, number>();
let coreFingerprint: string | null = null;

const holder = (id: string, name: string): Holder => ({
  id,
  name,
  backend: remote(id),
  available: () => connected.get(id)?.status === "active",
  latency: () => latency.get(id) ?? NODE_TIMEOUT_MS / 4,
});

/**
 * The active nodes, from the database, as holders of their regions: what they said when they connected,
 * or (not connected) what they last said. The others hold nothing.
 */
async function loadActive() {
  const rows = await sql<{ id: string; name: string; kind: string; regions: HeldRegion[]; disabledRegions: string[] }[]>`
    SELECT id, name, kind, regions, disabled_regions FROM nodes WHERE status = 'active' ORDER BY created_at`;
  const next = new Map(rows.map((r) => [r.id, r.name]));
  community = new Set(rows.filter((r) => r.kind === "public").map((r) => r.id));
  disabled = new Map(rows.map((r) => [r.id, new Set(r.disabledRegions)]));
  for (const id of active.keys()) if (!next.has(id)) dropHolder(id);
  for (const r of rows) serve(r.id, r.name, connected.get(r.id)?.hello.regions ?? r.regions);
  active = next;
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
  return new NodeUnavailable(why);
};

const isHits = (v: unknown): v is Hit[] => Array.isArray(v) && v.every((h) => h && typeof h === "object" && !Array.isArray(h));

function remote(id: string): Backend {
  async function ask<O extends Operation>(op: O, body: Operations[O][0]): Promise<Operations[O][1]> {
    const c = connected.get(id);
    if (!c || c.status !== "active") throw unavailable(id, "not connected");
    const started = performance.now();
    try {
      const answer = await c.link.request<Operations[O][1]>(op, body, NODE_TIMEOUT_MS);
      const ms = performance.now() - started;
      latency.set(id, (latency.get(id) ?? ms) * 0.8 + ms * 0.2);
      return answer;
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

const isBox = (b: unknown): b is [number, number, number, number] =>
  Array.isArray(b) &&
  b.length === 4 &&
  b.every((n) => typeof n === "number" && Number.isFinite(n)) &&
  Math.abs(b[0]) <= 180 && Math.abs(b[2]) <= 180 && b[1] >= -90 && b[3] <= 90 && b[1] <= b[3];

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
        boxes: Array.isArray(r.boxes) ? r.boxes.filter(isBox).slice(0, 2000) : [],
        bytes: count(r.bytes),
        languages: Array.isArray(r.languages) ? r.languages.filter((l) => typeof l === "string" && /^[a-z]{2,3}$/.test(l)).slice(0, 50) : [],
        houseNumbers: r.houseNumbers === true,
        autoUpdate: r.autoUpdate === true,
      })),
    countries: Array.isArray(h.countries) ? h.countries.slice(0, 400) : [],
    jobs: Array.isArray(h.jobs) ? h.jobs.slice(0, 50).map(cleanReport).filter((j) => j !== null) : [],
    invite: text(h.invite, 100) || undefined,
  };
}

const JOB_STATUSES = new Set<JobReport["status"]>(["running", "done", "failed", "cancelled"]);
const PHASES = new Set(["download", "rows", "indexes", "swap", "done"]);

/** A node's word on an import: numbers and a short message, nothing else kept. */
function cleanReport(r: unknown): JobReport | null {
  const j = r as JobReport;
  if (!j || !Number.isSafeInteger(j.id) || !JOB_STATUSES.has(j.status)) return null;
  const p = (j.progress && typeof j.progress === "object" ? j.progress : {}) as Record<string, unknown>;
  return {
    id: j.id,
    status: j.status,
    progress: {
      ...(PHASES.has(p.phase as string) ? { phase: p.phase as JobReport["progress"]["phase"] } : {}),
      lines: count(p.lines),
      features: count(p.features),
      addresses: count(p.addresses),
      bytes: count(p.bytes),
      totalBytes: typeof p.totalBytes === "number" ? count(p.totalBytes) : null,
      ...(p.skipped ? { skipped: count(p.skipped), skipReason: text(p.skipReason, 300) } : {}),
    },
    error: j.error ? text(j.error, 500) : null,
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
    // A node seen for the first time (Settings → registration).
    const registration = settings().nodes.registration;
    if (registration === "closed") return refuse("This core doesn't accept new nodes");
    if (tooManyNewcomers(socket.remoteAddress ?? "")) return refuse("Too many new nodes from this address: try again later");
    const [{ pending }] = await sql<{ pending: number }[]>`SELECT count(*)::int AS pending FROM nodes WHERE status = 'pending'`;
    const invite = hello.invite ? await useInvite(hello.invite) : null;
    if (hello.invite && !invite) return refuse("This invite code isn't valid: it was used, it expired or it was deleted");
    if (!invite && registration === "invite") return refuse("This core accepts new nodes by invitation only: ask its admin for an invite code (NODE_INVITE)");
    // Your own server (an "own" invite) is let in at once; others wait for an admin.
    const own = invite?.kind === "own";
    if (!own && pending >= MAX_PENDING) return refuse("Too many nodes are waiting for approval: try again later");
    [row] = await sql<NodeRow[]>`
      INSERT INTO nodes (id, name, fingerprint, certificate, kind, status, approved_at, approved_by, invite_id)
      VALUES (${`n_${randomBytes(5).toString("hex")}`}, ${hello.name}, ${fp}, ${certificate}, ${own ? "own" : "public"}, ${own ? "active" : "pending"},
        ${own ? new Date() : null}, ${own ? invite.createdBy : null}, ${invite?.id ?? null})
      RETURNING ${COLUMNS}`;
    if (invite) await sql`UPDATE node_invites SET used_by = ${row.id} WHERE id = ${invite.id}`;
    console.log(`New node "${hello.name}" (${row.id}) from ${socket.remoteAddress}${invite ? ` with invite ${invite.id}` : ""}${own ? ", active" : ", waiting for approval"}`);
    if (own) await loadActive();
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
  link.onMessage = (m) => {
    if (m.t !== "job" || connection.status !== "active") return;
    const report = cleanReport(m);
    if (report) jobEvents.report(id, report);
  };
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
    active.set(id, hello.name);
    serve(id, hello.name, hello.regions);
    console.log(`Node "${hello.name}" (${id}) connected: ${hello.regions.map((r) => r.id).join(", ") || "no regions"}`);
    await adoptCountries(hello.countries);
    clearCache();
    jobEvents.connected(id, hello.jobs);
  }
}

/** Starts listening for nodes; returns this core's fingerprint, which nodes pin. */
export async function startFederation(): Promise<string> {
  checkPostQuantum();
  const me = await ownIdentity(`GeoPol core ${new URL(PUBLIC_URL).host}`);
  coreFingerprint = me.fingerprint;
  await loadActive();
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
  setInterval(() => void refreshNodes(), 60_000).unref();
  return me.fingerprint;
}

/** Asks each connected active node what it holds now (it may have imported or removed a region). */
async function refreshNodes() {
  for (const id of connected.keys()) {
    await refreshNode(id).catch((e) => console.warn(`Node ${id}: can't read what it holds (${e instanceof Error ? e.message : e})`));
  }
}

/** Asks one node what it holds now. */
export async function refreshNode(id: string) {
  await applyHoldings(id, await nodeRequest(id, "status", {}, 30_000));
}

/** What routing cares about: which regions, which data, where. Sizes change all the time; these don't. */
const routingKey = (regions: HeldRegion[]) => JSON.stringify(regions.map((r) => [r.id, r.dumpDate, r.importedAt, r.countries, r.boxes]));

/** Takes in what a node says it holds now (after an import, a removal, or the minute's check). */
export async function applyHoldings(id: string, holdings: Holdings) {
  const c = connected.get(id);
  if (!c || c.status !== "active") return;
  const fresh = cleanHello({ ...c.hello, ...holdings, jobs: [] });
  fresh.jobs = c.hello.jobs;
  const changed = routingKey(fresh.regions) !== routingKey(c.hello.regions);
  c.hello = fresh;
  await sql`UPDATE nodes SET capacity = ${sql.json(fresh.capacity as never)}, regions = ${sql.json(fresh.regions as never)}, last_seen_at = now() WHERE id = ${id}`;
  if (changed) {
    console.log(`Node "${fresh.name}" (${id}) now holds: ${fresh.regions.map((r) => r.id).join(", ") || "no regions"}`);
    serve(id, fresh.name, fresh.regions);
    await adoptCountries(fresh.countries);
    clearCache();
  }
}

/** Asks an active, connected node to do something (imports and removals: not the queries' timeout). */
export async function nodeRequest<O extends Operation>(id: string, op: O, body: Operations[O][0], timeoutMs: number): Promise<Operations[O][1]> {
  const c = connected.get(id);
  if (!c || c.status !== "active") throw new HttpError(503, `The node ${active.get(id) ?? id} isn't connected`);
  return c.link.request<Operations[O][1]>(op, body, timeoutMs);
}

/** Whether a node can be sent work now. */
export const nodeReady = (id: string) => connected.get(id)?.status === "active";

// ---------- The dashboard's view ----------

export async function listNodes() {
  const rows = await sql<NodeRow[]>`SELECT ${COLUMNS} FROM nodes ORDER BY created_at`;
  return {
    enabled: FEDERATION_PORT !== null,
    port: FEDERATION_PORT,
    address: FEDERATION_ADDRESS,
    fingerprint: coreFingerprint,
    protocol: PROTOCOL,
    nodes: rows.map((r) => ({
      ...r,
      // What it holds now (connected), or said last.
      regions: connected.get(r.id)?.hello.regions ?? r.regions,
      connected: connected.has(r.id),
      connectedSince: connected.get(r.id)?.since ?? null,
      latencyMs: latency.get(r.id) ?? null,
    })),
  };
}

export async function updateNode(
  id: string,
  changes: { status?: NodeRow["status"]; kind?: NodeRow["kind"]; disabledRegions?: string[] },
  by: string,
) {
  const [row] = await sql<NodeRow[]>`SELECT ${COLUMNS} FROM nodes WHERE id = ${id}`;
  if (!row) throw new HttpError(404, "No such node");
  const status = changes.status ?? row.status;
  await sql`
    UPDATE nodes SET status = ${status}, kind = ${changes.kind ?? row.kind}, disabled_regions = ${changes.disabledRegions ?? row.disabledRegions},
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
      if (status === "active") {
        await adoptCountries(c.hello.countries);
        jobEvents.connected(id, c.hello.jobs);
      }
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
