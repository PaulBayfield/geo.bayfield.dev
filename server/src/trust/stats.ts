// What's measured about each node, for its trust score (docs/distributed.md): its answers (how many,
// how many failed or were invalid, how fast), whether it was connected while active, and its probes.
// Counted in memory and added to node_stats (one row per node and day) every minute.

import { sql } from "../db.ts";

/** Upper bounds of the answer-time buckets, in ms (the last bucket: above 2000). */
export const LATENCY_BOUNDS = [25, 50, 100, 150, 250, 500, 1000, 2000];

interface Counts {
  requests: number;
  failures: number;
  invalid: number;
  latency: number[];
  upSeconds: number;
  expectedSeconds: number;
  probesOk: number;
  probesFailed: number;
}

const empty = (): Counts => ({ requests: 0, failures: 0, invalid: 0, latency: Array(LATENCY_BOUNDS.length + 1).fill(0), upSeconds: 0, expectedSeconds: 0, probesOk: 0, probesFailed: 0 });

let pending = new Map<string, Counts>();
const of = (id: string) => pending.get(id) ?? pending.set(id, empty()).get(id)!;

export function answered(id: string, ms: number) {
  const c = of(id);
  c.requests++;
  const i = LATENCY_BOUNDS.findIndex((b) => ms < b);
  c.latency[i === -1 ? LATENCY_BOUNDS.length : i]++;
}

export function failed(id: string) {
  const c = of(id);
  c.requests++;
  c.failures++;
}

/** An answer that came back but didn't pass the checks (counted as a request too). */
export function invalid(id: string) {
  const c = of(id);
  c.requests++;
  c.invalid++;
}

export function probed(id: string, ok: number, bad: number) {
  const c = of(id);
  c.probesOk += ok;
  c.probesFailed += bad;
}

/** Some seconds passed: an active node should have been connected all along. */
export function elapsed(id: string, connected: boolean, seconds: number) {
  const c = of(id);
  c.expectedSeconds += seconds;
  if (connected) c.upSeconds += seconds;
}

/** Adds what was counted to today's rows. */
export async function flush() {
  const batch = pending;
  pending = new Map();
  for (const [id, c] of batch) {
    await sql`
      INSERT INTO node_stats (node_id, requests, failures, invalid, latency, up_seconds, expected_seconds, probes_ok, probes_failed)
      SELECT ${id}, ${c.requests}, ${c.failures}, ${c.invalid}, ${c.latency}, ${c.upSeconds}, ${c.expectedSeconds}, ${c.probesOk}, ${c.probesFailed}
      WHERE EXISTS (SELECT 1 FROM nodes WHERE id = ${id})
      ON CONFLICT (node_id, day) DO UPDATE SET
        requests = node_stats.requests + excluded.requests,
        failures = node_stats.failures + excluded.failures,
        invalid = node_stats.invalid + excluded.invalid,
        latency = (SELECT array_agg(a + b ORDER BY i) FROM unnest(node_stats.latency, excluded.latency) WITH ORDINALITY AS t(a, b, i)),
        up_seconds = node_stats.up_seconds + excluded.up_seconds,
        expected_seconds = node_stats.expected_seconds + excluded.expected_seconds,
        probes_ok = node_stats.probes_ok + excluded.probes_ok,
        probes_failed = node_stats.probes_failed + excluded.probes_failed`.catch((e) => console.warn(`Node ${id}: can't save its stats:`, e));
  }
}
