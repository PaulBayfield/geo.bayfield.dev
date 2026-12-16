// Read replicas (optional): DATABASE_READ_URLS, comma-separated, PostgreSQL streaming replicas of
// DATABASE_URL. Geocoding reads (node/queries.ts) take turns between the primary and the replicas that
// have every region the query needs; everything else (imports, settings, the dashboard, the trust
// score) stays on the primary. For when one server gets more queries than one database can answer:
// the core still sees one server (docs/distributed.md, step 8).
//
// Whether a replica has a region: when this server first sees a region's import (holdings), or edits
// custom places, it notes the primary's WAL position; a replica answers for that region once it has
// replayed past it. Until then that region's queries go elsewhere, so a fresh import is never missing.
// A replica more than REPLICA_MAX_LAG_S behind (the age of the oldest write it hasn't replayed,
// sampled every 2 s), unreachable, or replicating another database gets nothing until it's back.

import postgres from "postgres";
import { DATABASE_URL } from "./config.ts";
import { sql, type Sql } from "./db.ts";

const URLS = (process.env.DATABASE_READ_URLS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const MAX_LAG_S = Number(process.env.REPLICA_MAX_LAG_S ?? 30);
const CHECK_MS = 2000;

interface Replica {
  /** host:port/database, without the password. */
  name: string;
  sql: Sql;
  /** How far it has replayed (a WAL position), as of the last check. */
  replayed: bigint;
  /** Can it take queries: reachable, a replica of this primary, not too far behind. */
  usable: boolean;
  /** Why not, for the log and the health check. */
  state: string;
  lagSeconds: number | null;
}

const replicas: Replica[] = [];
/** The primary's WAL position over the last minutes, to tell how far behind a replica is in seconds. */
const samples: { at: number; lsn: bigint }[] = [];
/** The position a replica must have replayed to have each region (its import, its latest edit). */
const needed = new Map<string, bigint>();
/** What every replica must have replayed for any region: the primary's position at startup. */
let floor: bigint | null = null;
/** The imports already noted, by region (its imported_at). */
const seenImports = new Map<string, string | null>();
let turn = 0;

const nameOf = (url: string) => {
  const u = new URL(url);
  return `${u.hostname}:${u.port || 5432}${u.pathname}`;
};

const lsnNow = async () => BigInt((await sql<{ lsn: string }[]>`SELECT (pg_current_wal_lsn() - '0/0')::text AS lsn`)[0].lsn);

/** Starts checking the replicas, if there are any. */
export async function startReplicas() {
  if (!URLS.length) return;
  const [{ id }] = await sql<{ id: string }[]>`SELECT system_identifier::text AS id FROM pg_control_system()`;
  for (const url of URLS) {
    if (url === DATABASE_URL) continue;
    replicas.push({
      name: nameOf(url),
      sql: postgres(url, { max: Number(process.env.DATABASE_POOL_MAX ?? 10), idle_timeout: 60, onnotice: () => {}, transform: postgres.camel }) as unknown as Sql,
      replayed: 0n,
      usable: false,
      state: "not checked yet",
      lagSeconds: null,
    });
  }
  floor = await lsnNow();
  samples.push({ at: Date.now(), lsn: floor });
  const check = async () => {
    try {
      const lsn = await lsnNow();
      const now = Date.now();
      if (lsn !== samples.at(-1)!.lsn) samples.push({ at: now, lsn });
      while (samples.length > 1 && samples[1].at < now - (MAX_LAG_S + 60) * 1000) samples.shift();
    } catch {
      return; // The primary is away: nothing to compare with (and nothing answers anyway).
    }
    await Promise.all(replicas.map((r) => checkReplica(r, id)));
  };
  await check();
  setInterval(() => void check(), CHECK_MS).unref();
  console.log(`Read replicas: ${replicas.map((r) => `${r.name} (${r.state})`).join(", ")}`);
}

async function checkReplica(r: Replica, primaryId: string) {
  let state: string;
  try {
    const [row] = await r.sql<{ id: string; recovering: boolean; replayed: string | null }[]>`
      SELECT system_identifier::text AS id, pg_is_in_recovery() AS recovering,
             (pg_last_wal_replay_lsn() - '0/0')::text AS replayed
      FROM pg_control_system()`;
    if (row.id !== primaryId || !row.recovering || row.replayed === null) {
      state = "not a replica of this database";
      r.lagSeconds = null;
    } else {
      r.replayed = BigInt(row.replayed);
      // The age of the oldest write it hasn't replayed: 0 when it has them all.
      const behind = samples.find((s) => s.lsn > r.replayed);
      r.lagSeconds = behind ? Math.round((Date.now() - behind.at) / 1000) : 0;
      state = r.lagSeconds > MAX_LAG_S ? `${r.lagSeconds} s behind` : "ready";
    }
  } catch (e) {
    state = `unreachable: ${(e as Error).message}`;
    r.lagSeconds = null;
  }
  setState(r, state);
}

/** "12 s behind" and "14 s behind" are the same state, for the log. */
const kind = (state: string) => state.replace(/^\d+ s behind$/, "behind").replace(/^unreachable: .*/, "unreachable");

function setState(r: Replica, state: string) {
  if (kind(state) !== kind(r.state)) console.log(`Read replica ${r.name}: ${state}`);
  r.state = state;
  r.usable = state === "ready";
}

/**
 * Reads these regions from the primary or a replica that has them all, in turns (without replicas, the
 * primary). A replica that fails (it went away since the last check, a conflict with what it's
 * replaying) leaves the query to the primary.
 */
export async function read<T>(regions: string[], query: (db: Sql) => Promise<T>): Promise<T> {
  const db = reader(regions);
  if (db === sql) return query(db);
  try {
    return await query(db);
  } catch (e) {
    const r = replicas.find((x) => x.sql === db)!;
    const code = String((e as { code?: unknown }).code ?? "");
    // Connection lost or refused, or the server shutting down: no more queries until the next check.
    if (/^(E[A-Z]+|CONNECT|08|57P0)/.test(code)) setState(r, `unreachable: ${(e as Error).message}`);
    return query(sql);
  }
}

function reader(regions: string[]): Sql {
  if (!replicas.length || floor === null) return sql;
  let need = floor;
  for (const id of regions) {
    const n = needed.get(id);
    if (n !== undefined && n > need) need = n;
  }
  const ready = replicas.filter((r) => r.usable && r.replayed >= need);
  const i = turn++ % (ready.length + 1);
  return i === 0 ? sql : ready[i - 1].sql;
}

/** A region was just written (custom places): replicas answer for it once they've replayed this. */
export async function wrote(region: string) {
  if (!replicas.length) return;
  needed.set(region, await lsnNow());
}

/** The regions this database holds, as just read: a new import is only read from replicas that have it. */
export async function noteImports(regions: { id: string; importedAt: string | null }[]) {
  if (!replicas.length) return;
  const changed = regions.filter((r) => seenImports.get(r.id) !== r.importedAt);
  if (!changed.length) return;
  const lsn = await lsnNow();
  for (const r of changed) {
    needed.set(r.id, lsn);
    seenImports.set(r.id, r.importedAt);
  }
}

/** For the health check (which anyone may read: no host names, the log has them). */
export const replicaStatus = () => replicas.map((r) => ({ ready: r.usable, lagSeconds: r.lagSeconds }));
