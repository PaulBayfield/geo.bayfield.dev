// Region imports, in the background: queued from the dashboard (install, update) or by the scheduler
// (Settings → Data → update every N days), each for one server: this one, or a node (which runs it on
// its own database and reports its progress over the link, docs/distributed.md).
//
// Each server imports one region at a time, and servers import in parallel. A region is imported on
// one server at a time: while one of its holders updates, the others keep answering with the data
// they have (and an update only swaps the new tables in at its very end anyway).
//
// Progress is written to the jobs table every couple of seconds and kept in memory for the
// dashboard's live view.

import { clearCache } from "../cache.ts";
import { sql } from "../db.ts";
import { loadCountries } from "../geocode.ts";
import { refreshLocal } from "../routing.ts";
import { HttpError } from "../http.ts";
import { settings } from "../settings.ts";
import { applyHoldings, jobEvents, nodeReady, nodeRequest, refreshNode } from "../federation/server.ts";
import type { HeldRegion, JobReport } from "../federation/protocol.ts";
import { catalog } from "./catalog.ts";
import { dropLeftovers, importRegion, removeRegion, type Progress } from "./run.ts";

export interface Job {
  id: number;
  region: string;
  name: string;
  path: string;
  action: "install" | "update";
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  options: { languages: string[]; houseNumbers: boolean; url: string };
  progress: Partial<Progress>;
  error: string | null;
  createdBy: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  /** The node it runs on; null: this server. */
  nodeId: string | null;
}

/** "local" for this server, else the node's id. */
export const LOCAL = "local";
const serverOf = (j: Pick<Job, "nodeId">) => j.nodeId ?? LOCAL;

/** The running jobs, one per server at most: their live progress, and how to stop a local one. */
const running = new Map<number, { server: string; region: string; progress: Partial<Progress> | null; abort?: AbortController }>();

/** The first running job (the overview shows one). */
export const liveProgress = () => {
  const [id, r] = [...running][0] ?? [];
  return id === undefined ? null : { id, progress: r!.progress };
};

/** Each running job's live progress, by id. */
export const liveJobs = () => new Map([...running].map(([id, r]) => [id, r.progress]));

/** What a node reported holding, from its last report (connected or not). */
async function nodeRegion(nodeId: string, regionId: string): Promise<HeldRegion | undefined> {
  const [row] = await sql<{ regions: HeldRegion[] }[]>`SELECT regions FROM nodes WHERE id = ${nodeId}`;
  return row?.regions.find((r) => r.id === regionId);
}

/**
 * Queues an install or update of a catalog region on a server (or does nothing if one is already
 * queued or running there).
 */
export async function enqueue(
  regionId: string,
  by: string | null,
  opts: { languages?: string[]; houseNumbers?: boolean; server?: string } = {},
): Promise<Job> {
  const region = (await catalog()).find((r) => r.id === regionId);
  if (!region) throw new HttpError(404, "This region isn't in the catalog (any more)");
  const nodeId = !opts.server || opts.server === LOCAL ? null : opts.server;
  if (nodeId) {
    const [node] = await sql<{ status: string }[]>`SELECT status FROM nodes WHERE id = ${nodeId}`;
    if (!node) throw new HttpError(404, "No such node");
    if (node.status !== "active") throw new HttpError(409, "Only an active node can import regions");
  }
  const [busy] = await sql<Job[]>`
    SELECT * FROM jobs WHERE region = ${regionId} AND node_id IS NOT DISTINCT FROM ${nodeId} AND status IN ('queued', 'running')`;
  if (busy) return busy;
  const installed = nodeId
    ? await nodeRegion(nodeId, regionId)
    : (await sql<{ languages: string[]; houseNumbers: boolean }[]>`SELECT languages, house_numbers FROM regions WHERE id = ${regionId}`)[0];
  const d = settings().data;
  const options = {
    languages: opts.languages ?? installed?.languages ?? d.languages,
    houseNumbers: opts.houseNumbers ?? installed?.houseNumbers ?? d.houseNumbers,
    url: region.url,
  };
  const [job] = await sql<Job[]>`
    INSERT INTO jobs (region, name, path, action, options, created_by, node_id)
    VALUES (${regionId}, ${region.name}, ${region.path}, ${installed ? "update" : "install"}, ${sql.json(options)}, ${by}, ${nodeId})
    RETURNING *`;
  void runNext();
  return job;
}

export async function cancel(id: number) {
  const r = running.get(id);
  if (r?.abort) r.abort.abort();
  else if (r) {
    // On a node: it stops, and says so (the job ends then). Not connected: it ends here and now; if the
    // node was still importing, its report when it's back says so, and the next import overwrites it.
    try {
      await nodeRequest(r.server, "cancel", { id }, 10_000);
    } catch {
      await finish(id, "cancelled", "Cancelled", r.progress ?? {});
    }
  }
  await sql`UPDATE jobs SET status = 'cancelled', finished_at = now() WHERE id = ${id} AND status = 'queued'`;
}

/** Removes a region from a server. */
export async function remove(regionId: string, server = LOCAL) {
  const nodeId = server === LOCAL ? null : server;
  const [busy] = await sql`SELECT 1 FROM jobs WHERE region = ${regionId} AND node_id IS NOT DISTINCT FROM ${nodeId} AND status = 'running'`;
  if (busy) throw new HttpError(409, "This region is being imported there: cancel the import first");
  await sql`UPDATE jobs SET status = 'cancelled', finished_at = now() WHERE region = ${regionId} AND node_id IS NOT DISTINCT FROM ${nodeId} AND status = 'queued'`;
  if (nodeId) {
    await applyHoldings(nodeId, await nodeRequest(nodeId, "remove", { region: regionId }, 120_000));
  } else {
    await removeRegion(regionId);
    await refreshLocal();
  }
  clearCache();
}

/** Turns a region's automatic updates on or off, on a server. */
export async function setAutoUpdate(regionId: string, server: string, autoUpdate: boolean) {
  if (server === LOCAL) await sql`UPDATE regions SET auto_update = ${autoUpdate} WHERE id = ${regionId}`;
  else await applyHoldings(server, await nodeRequest(server, "configure", { region: regionId, autoUpdate }, 30_000));
}

/** A node forgotten or revoked: its waiting imports won't run, its running one won't be heard of. */
export async function forgetNodeJobs(nodeId: string) {
  for (const [id, r] of running) if (r.server === nodeId) await finish(id, "failed", "The node was removed", r.progress ?? {});
  await sql`UPDATE jobs SET status = 'cancelled', finished_at = now() WHERE node_id = ${nodeId} AND status = 'queued'`;
}

// ---------- The queue ----------

let draining = false;
let again = false;

/**
 * Starts what can start: the oldest queued job of each server that isn't importing, unless its region
 * is being imported elsewhere or its node isn't connected (it waits).
 */
async function runNext() {
  if (draining) {
    again = true;
    return;
  }
  draining = true;
  try {
    do {
      again = false;
      // Ids are bigserial, which postgres.js reads as strings: numbers here (the node checks).
      const queued = (await sql<Job[]>`SELECT * FROM jobs WHERE status = 'queued' ORDER BY id`).map((j) => ({ ...j, id: Number(j.id) }));
      const servers = new Set([...running.values()].map((r) => r.server));
      const regions = new Set([...running.values()].map((r) => r.region));
      for (const job of queued) {
        const server = serverOf(job);
        if (servers.has(server) || regions.has(job.region)) continue;
        if (job.nodeId && !nodeReady(job.nodeId)) continue;
        servers.add(server);
        regions.add(job.region);
        void (job.nodeId ? runRemote(job) : runLocal(job)).finally(() => void runNext());
      }
    } while (again);
  } finally {
    draining = false;
  }
}

async function runLocal(job: Job) {
  const abort = new AbortController();
  running.set(job.id, { server: LOCAL, region: job.region, progress: null, abort });
  await sql`UPDATE jobs SET status = 'running', started_at = now() WHERE id = ${job.id}`;
  let saved = 0;
  try {
    const result = await importRegion({
      region: job.region,
      name: job.name,
      path: job.path,
      source: job.options.url,
      languages: job.options.languages,
      houseNumbers: job.options.houseNumbers,
      signal: abort.signal,
      onProgress: (p) => {
        const r = running.get(job.id);
        if (r) r.progress = p;
        if (Date.now() - saved > 2000) {
          saved = Date.now();
          void sql`UPDATE jobs SET progress = ${sql.json(p as never)} WHERE id = ${job.id}`.catch(() => {});
        }
      },
    });
    // Served first, then done: a job shown done means its region answers.
    await loadCountries();
    await refreshLocal();
    clearCache();
    await sql`UPDATE jobs SET status = 'done', progress = ${sql.json(result as never)}, finished_at = now() WHERE id = ${job.id}`;
    console.log(`Imported ${job.name}: ${result.features} features, ${result.addresses} addresses`);
  } catch (e) {
    const cancelled = abort.signal.aborted;
    const message = cancelled ? "Cancelled" : (e as Error).message;
    console.warn(`Import of ${job.name} failed:`, e);
    await sql`UPDATE jobs SET status = ${cancelled ? "cancelled" : "failed"}, error = ${message}, finished_at = now() WHERE id = ${job.id}`;
  } finally {
    running.delete(job.id);
  }
}

/** Waiters for remote jobs: resolved when the job ends (reported by the node, or given up on). */
const ends = new Map<number, () => void>();

/** Sends a job to its node; resolves when the node says it ended. */
async function runRemote(job: Job) {
  const nodeId = job.nodeId!;
  running.set(job.id, { server: nodeId, region: job.region, progress: null });
  const ended = new Promise<void>((resolve) => ends.set(job.id, resolve));
  await sql`UPDATE jobs SET status = 'running', started_at = now() WHERE id = ${job.id}`;
  try {
    await nodeRequest(nodeId, "import", {
      id: job.id,
      region: job.region,
      name: job.name,
      path: job.path,
      url: job.options.url,
      languages: job.options.languages,
      houseNumbers: job.options.houseNumbers,
    }, 30_000);
  } catch (e) {
    await finish(job.id, "failed", `The node didn't start it: ${e instanceof Error ? e.message : e}`, {});
  }
  await ended;
}

/** A remote job ended (or is given up on): the table, the queue, and what the node holds now. */
async function finish(id: number, status: JobReport["status"], error: string | null, progress: Partial<Progress>) {
  const r = running.get(id);
  // Served first, then done: a job shown done means its region answers. (It stays running meanwhile,
  // so nothing else starts on that server or region.)
  if (status === "done" && r) {
    console.log(`Node ${r.server} imported ${r.region}: ${progress.features} features, ${progress.addresses} addresses`);
    await refreshNode(r.server).catch((e) => console.warn(`Node ${r.server}: can't read what it holds after its import:`, e));
  }
  running.delete(id);
  await sql`
    UPDATE jobs SET status = ${status}, error = ${error}, progress = ${sql.json(progress as never)}, finished_at = now()
    WHERE id = ${id} AND status IN ('queued', 'running')`;
  ends.get(id)?.();
  ends.delete(id);
}

let saved = new Map<number, number>();

jobEvents.report = (nodeId, report) => {
  const r = running.get(report.id);
  if (!r || r.server !== nodeId) return;
  if (report.status === "running") {
    r.progress = report.progress;
    if (Date.now() - (saved.get(report.id) ?? 0) > 2000) {
      saved.set(report.id, Date.now());
      void sql`UPDATE jobs SET progress = ${sql.json(report.progress as never)} WHERE id = ${report.id}`.catch(() => {});
    }
    return;
  }
  saved.delete(report.id);
  void finish(report.id, report.status, report.error, report.progress);
};

/**
 * An active node (re)connected: the jobs it was running end the way it says (or failed, if it doesn't
 * know them: it restarted), and the queue may have work for it.
 */
jobEvents.connected = (nodeId, recent) => {
  void (async () => {
    const mine = await sql<{ id: string; region: string }[]>`SELECT id, region FROM jobs WHERE node_id = ${nodeId} AND status = 'running'`;
    for (const { id: raw, region } of mine) {
      const id = Number(raw);
      const report = recent.find((j) => j.id === id);
      if (!running.has(id)) running.set(id, { server: nodeId, region, progress: null });
      if (!report) await finish(id, "failed", "Interrupted: the node restarted", running.get(id)?.progress ?? {});
      else if (report.status === "running") running.get(id)!.progress = report.progress;
      else await finish(id, report.status, report.error, report.progress);
    }
    await runNext();
  })().catch((e) => console.warn(`Node ${nodeId}: can't settle its imports:`, e));
};

/**
 * At startup: a local import that was running when the server stopped won't finish. A node's may have
 * (it runs on its own): it's settled when the node connects. Then resume the queue.
 */
export async function resumeJobs() {
  await sql`UPDATE jobs SET status = 'failed', error = 'Interrupted: the server restarted', finished_at = now() WHERE status = 'running' AND node_id IS NULL`;
  await dropLeftovers().catch((e) => console.warn("Can't clean up unfinished imports:", e));
  for (const j of await sql<Job[]>`SELECT * FROM jobs WHERE status = 'running' AND node_id IS NOT NULL`) {
    running.set(Number(j.id), { server: j.nodeId!, region: j.region, progress: j.progress });
    ends.set(Number(j.id), () => void runNext());
  }
  void runNext();
}

/**
 * Every hour: queue an update for regions older than the setting (Settings → Data), on this server and
 * on each active node (from what it last reported). A region held twice is updated once per holder,
 * one holder at a time (runNext).
 */
export function startScheduler() {
  const tick = async () => {
    const days = settings().data.updateEveryDays;
    if (!days) return;
    const cutoff = Date.now() - days * 86_400_000;
    const due = await sql<{ id: string }[]>`SELECT id FROM regions WHERE auto_update AND imported_at < ${new Date(cutoff)}`;
    for (const r of due) await enqueue(r.id, null).catch((e) => console.warn(`Scheduled update of ${r.id} failed to queue:`, e));
    const nodes = await sql<{ id: string; regions: HeldRegion[] }[]>`SELECT id, regions FROM nodes WHERE status = 'active'`;
    for (const n of nodes)
      for (const r of n.regions)
        if (r.autoUpdate && r.importedAt && Date.parse(r.importedAt) < cutoff)
          await enqueue(r.id, null, { server: n.id }).catch((e) => console.warn(`Scheduled update of ${r.id} on ${n.id} failed to queue:`, e));
  };
  setInterval(() => void tick().catch(() => {}), 60 * 60_000);
}
