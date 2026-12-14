// Each node's trust score, 0 to 100 (docs/distributed.md), from the last 7 days of node_stats and
// what it holds. Computed every 10 minutes; a part with nothing measured yet counts as the node's
// starting point: 100 for your own nodes, 50 for community ones (probation).
//
//   availability  30   connected while active, and answers that didn't fail or time out (the worse
//                      of the two): 100 from 99%, 0 at 80% or less
//   speed         15   95th percentile of its answer times: 100 up to 150 ms, 0 from 2 s
//   valid         20   answers passing the checks (trust/checks.ts): each 1% failing costs 10 points
//   probes        20   probes passed (trust/probes.ts): 100 from 90%, 0 at 50% or less
//   freshness     10   its regions' dumps against the catalog's: 100 within 14 days, 0 at 90
//   history        5   time since it was approved: 100 after 30 days
//
// A serious fault isn't averaged away: the score is at most the worst of availability, valid answers
// and probes, plus 35 (a node down half the time, or failing half its probes, ends below 40).
//
// A part counts once enough of it is measured (an hour connected, 50 answers, 16 probes): a restart
// in the first minutes isn't a 50% uptime.
//
// Effects, on community nodes: below 70, `near` is rounded for it (federation/server.ts); its
// regions need a score by their size (scoreNeeded); below 40, it's suspended (once 6 hours of it
// have been measured), with the reason shown on the Nodes page. Your own nodes are only warned.

import { sql } from "../db.ts";
import { catalog } from "../import/catalog.ts";
import { activeNodes, setScore, updateNode } from "../federation/server.ts";
import type { HeldRegion } from "../federation/protocol.ts";
import { LATENCY_BOUNDS, elapsed, flush } from "./stats.ts";
import { probeRound } from "./probes.ts";

export const WEIGHTS = { availability: 30, speed: 15, valid: 20, probes: 20, freshness: 10, history: 5 } as const;
export type Part = keyof typeof WEIGHTS;

const SUSPEND_BELOW = 40;
/** Availability counts once there's this much of it. */
const MIN_UPTIME_SECONDS = 3600;
const MIN_REQUESTS = 50;
const MIN_PROBES = 16;
/** How often whether active nodes are connected is checked. */
const SAMPLE_SECONDS = 10;
/** Measured for at least this long before a node is suspended for its score. */
const MIN_EXPECTED_SECONDS = 6 * 3600;

const clamp = (n: number) => Math.max(0, Math.min(100, n));
/** 100 at or below \`good\`, 0 at or beyond \`bad\`, linear between (either direction). */
const scale = (v: number, good: number, bad: number) => clamp((100 * (bad - v)) / (bad - good));

interface Week {
  requests: number;
  failures: number;
  invalid: number;
  latency: number[];
  upSeconds: number;
  expectedSeconds: number;
  probesOk: number;
  probesFailed: number;
}

/** The answer time under which 95% of answers came, in ms (the upper bound of its bucket). */
function p95(latency: number[]) {
  const total = latency.reduce((a, b) => a + b, 0);
  if (!total) return null;
  let seen = 0;
  for (let i = 0; i < latency.length; i++) {
    seen += latency[i];
    if (seen >= total * 0.95) return LATENCY_BOUNDS[i] ?? 4000;
  }
  return 4000;
}

export function parts(w: Week, regions: HeldRegion[], approvedAt: Date | null, latest: Map<string, string | null>): Record<Part, number | null> {
  // Too little measured says nothing yet (a restart in the first minutes isn't a 50% uptime).
  const uptime = w.expectedSeconds >= MIN_UPTIME_SECONDS ? w.upSeconds / w.expectedSeconds : null;
  const success = w.requests >= MIN_REQUESTS ? 1 - w.failures / w.requests : null;
  const rate = (x: number | null) => (x === null ? null : scale(1 - x, 0.01, 0.2));
  const availability = uptime === null && success === null ? null : Math.min(rate(uptime) ?? 100, rate(success) ?? 100);
  const ms = p95(w.latency);
  const answers = w.requests - w.failures;
  const probes = w.probesOk + w.probesFailed;
  const lags = regions
    .map((r) => {
      const newest = latest.get(r.id);
      return newest && r.dumpDate ? (Date.parse(newest) - Date.parse(r.dumpDate)) / 86_400_000 : null;
    })
    .filter((d): d is number => d !== null);
  return {
    availability: availability === null ? null : Math.round(availability),
    speed: ms === null || w.requests < MIN_REQUESTS ? null : Math.round(scale(ms, 150, 2000)),
    valid: answers >= MIN_REQUESTS ? Math.round(clamp(100 - (1000 * w.invalid) / answers)) : null,
    probes: probes >= MIN_PROBES ? Math.round(scale(1 - w.probesOk / probes, 0.1, 0.5)) : null,
    freshness: lags.length ? Math.round(lags.reduce((a, d) => a + scale(d, 14, 90), 0) / lags.length) : null,
    history: approvedAt ? Math.round(clamp((100 * (Date.now() - approvedAt.getTime())) / (30 * 86_400_000))) : null,
  };
}

/** Parts whose failure says the node can't be relied on, whatever the others say. */
const CRITICAL: Part[] = ["availability", "valid", "probes"];
const CAP_ABOVE_WORST = 35;

export function total(p: Record<Part, number | null>, start: number) {
  let sum = 0;
  for (const [k, w] of Object.entries(WEIGHTS)) sum += (p[k as Part] ?? start) * w;
  const worst = Math.min(...CRITICAL.map((k) => p[k] ?? 100));
  return Math.round(Math.min(sum / 100, worst + CAP_ABOVE_WORST));
}

/** Scores every node that isn't pending or revoked; suspends community nodes far below. */
export async function scoreAll() {
  const nodes = await sql<{ id: string; name: string; kind: string; status: string; regions: HeldRegion[]; approvedAt: Date | null }[]>`
    SELECT id, name, kind, status, regions, approved_at FROM nodes WHERE status IN ('active', 'suspended')`;
  if (!nodes.length) return;
  const weeks = await sql<(Week & { nodeId: string })[]>`
    SELECT node_id, sum(requests)::int AS requests, sum(failures)::int AS failures, sum(invalid)::int AS invalid,
      sum(up_seconds)::int AS up_seconds, sum(expected_seconds)::int AS expected_seconds,
      sum(probes_ok)::int AS probes_ok, sum(probes_failed)::int AS probes_failed,
      (SELECT array_agg(s ORDER BY i) FROM (
        SELECT i, sum(v)::int AS s FROM node_stats n2, unnest(n2.latency) WITH ORDINALITY AS t(v, i)
        WHERE n2.node_id = n.node_id AND n2.day > current_date - 7 GROUP BY i) b) AS latency
    FROM node_stats n WHERE day > current_date - 7 GROUP BY node_id`;
  const byNode = new Map(weeks.map((w) => [w.nodeId, w]));
  const latest = new Map((await catalog().catch(() => [])).map((c) => [c.id, c.updatedAt]));
  for (const n of nodes) {
    const w = byNode.get(n.id) ?? { requests: 0, failures: 0, invalid: 0, latency: [], upSeconds: 0, expectedSeconds: 0, probesOk: 0, probesFailed: 0 };
    const p = parts({ ...w, latency: w.latency ?? [] }, n.regions, n.approvedAt, latest);
    const score = total(p, n.kind === "own" ? 100 : 50);
    await sql`UPDATE nodes SET score = ${score}, score_parts = ${sql.json(p as never)} WHERE id = ${n.id}`;
    await sql`
      INSERT INTO node_stats (node_id, score) VALUES (${n.id}, ${score})
      ON CONFLICT (node_id, day) DO UPDATE SET score = excluded.score`;
    await setScore(n.id, score);
    if (n.kind === "public" && n.status === "active" && score < SUSPEND_BELOW && w.expectedSeconds >= MIN_EXPECTED_SECONDS) {
      const worst = (Object.entries(p) as [Part, number | null][]).filter(([, v]) => v !== null).sort((a, b) => a[1]! - b[1]!)[0];
      const reason = `Trust score ${score}, below ${SUSPEND_BELOW}${worst ? ` (worst: ${worst[0]} ${worst[1]})` : ""}`;
      console.warn(`Node "${n.name}" (${n.id}) suspended: ${reason}`);
      await updateNode(n.id, { status: "suspended" }, null, reason);
    } else if (score < 70) console.warn(`Node "${n.name}" (${n.id}): trust score ${score}`);
  }
}

/** Every 10 s, whether active nodes are there; every minute, the counts saved. */
export function startTrust() {
  setInterval(() => {
    for (const n of activeNodes()) elapsed(n.id, n.connected, SAMPLE_SECONDS);
  }, SAMPLE_SECONDS * 1000).unref();
  setInterval(() => void flush(), 60_000).unref();
  setTimeout(() => void scoreAll().catch((e) => console.warn("Can't score nodes:", e)), 30_000).unref();
  setInterval(() => void scoreAll().catch((e) => console.warn("Can't score nodes:", e)), 10 * 60_000).unref();
  setTimeout(() => void probeRound().catch((e) => console.warn("Can't probe nodes:", e)), 90_000).unref();
  setInterval(() => void probeRound().catch((e) => console.warn("Can't probe nodes:", e)), 15 * 60_000).unref();
}
