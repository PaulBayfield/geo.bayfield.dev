// A node's imports, sent by the core: one at a time, run like an import on the core (import/run.ts),
// reported as they go (every 2 s) and when they end. A report that can't be sent (the link is down)
// isn't lost: the hello after the reconnection carries the latest ones, so the core learns how an
// import ended even if it ended while they weren't connected.

import { sql } from "../db.ts";
import type { Holdings, ImportJob, JobReport } from "../federation/protocol.ts";
import { importRegion, removeRegion } from "../import/run.ts";
import { holdings } from "./holdings.ts";

/** The latest imports, by job id (the newest last). */
const reports = new Map<number, JobReport>();
const KEEP = 20;
let current: { job: ImportJob; abort: AbortController } | null = null;

/** Where reports go: the link to the core, while there is one. */
let sink: ((r: JobReport) => void) | null = null;
export const reportTo = (send: ((r: JobReport) => void) | null) => (sink = send);

export const recentJobs = () => [...reports.values()];

function report(r: JobReport) {
  reports.delete(r.id);
  reports.set(r.id, r);
  while (reports.size > KEEP) reports.delete(reports.keys().next().value!);
  sink?.(r);
}

const valid = (j: ImportJob) =>
  Number.isSafeInteger(j?.id) &&
  typeof j.region === "string" && /^[\w./-]{1,100}$/.test(j.region) &&
  typeof j.name === "string" && typeof j.path === "string" &&
  typeof j.url === "string" && /^https:\/\//.test(j.url) &&
  Array.isArray(j.languages) && j.languages.every((l) => typeof l === "string" && /^[a-z]{2,3}$/.test(l)) &&
  typeof j.houseNumbers === "boolean";

export function startImport(job: ImportJob): { ok: true } {
  if (!valid(job)) throw new Error("Not a valid import");
  if (current?.job.id === job.id || reports.get(job.id)?.status === "running") return { ok: true };
  if (current) throw new Error(`This node is already importing ${current.job.name}`);
  const abort = new AbortController();
  current = { job, abort };
  let sent = 0;
  report({ id: job.id, status: "running", progress: {}, error: null });
  console.log(`Importing ${job.name} for the core (job ${job.id})`);
  void importRegion({
    region: job.region,
    name: job.name,
    path: job.path,
    source: job.url,
    languages: job.languages,
    houseNumbers: job.houseNumbers,
    signal: abort.signal,
    onProgress: (p) => {
      if (Date.now() - sent < 2000) return;
      sent = Date.now();
      report({ id: job.id, status: "running", progress: p, error: null });
    },
  }).then(
    (p) => {
      console.log(`Imported ${job.name}: ${p.features} features, ${p.addresses} addresses`);
      report({ id: job.id, status: "done", progress: p, error: null });
    },
    (e) => {
      const cancelled = abort.signal.aborted;
      if (!cancelled) console.warn(`Import of ${job.name} failed:`, e);
      report({ id: job.id, status: cancelled ? "cancelled" : "failed", progress: reports.get(job.id)?.progress ?? {}, error: cancelled ? "Cancelled" : (e as Error).message });
    },
  ).finally(() => {
    if (current?.job.id === job.id) current = null;
  });
  return { ok: true };
}

export function cancelImport(id: number): { ok: true } {
  if (current?.job.id === id) current.abort.abort();
  return { ok: true };
}

export async function removeHeld(region: string): Promise<Holdings> {
  if (current?.job.region === region) throw new Error("This region is being imported here: cancel the import first");
  await removeRegion(region);
  return holdings();
}

export async function configure(region: string, autoUpdate: boolean): Promise<Holdings> {
  await sql`UPDATE regions SET auto_update = ${autoUpdate === true} WHERE id = ${String(region)}`;
  return holdings();
}
