// Probes (docs/distributed.md): known places in a region, asked of the nodes holding it ("what's at
// this point?"), the answer checked against what we know is there. A region's probes come from a
// copy we trust, picked once and kept: this server's database, or one of your own nodes'; failing
// that (a region only community nodes hold), the dump itself, read once as a stream (it isn't kept).
//
// Every 15 minutes, each active node is asked about a few probes of one of its regions (in turns).
// Places change between dumps: a node passes most probes, not all, and its score allows for it.

import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import zlib from "node:zlib";
import { sql } from "../db.ts";
import { catalog } from "../import/catalog.ts";
import { jsonLines } from "../import/run.ts";
import { sampleRegion, type Probe } from "../node/sample.ts";
import { nodeRequest, probeTargets, type ProbeTarget } from "../federation/server.ts";
import type { HeldRegion } from "../federation/protocol.ts";
import type { Hit, ReverseParts } from "../node/queries.ts";
import * as stats from "./stats.ts";

/** Probes kept per region, and asked per round. */
const KEEP = 200;
const PER_ROUND = 8;
/** A probe set is picked again after this long (the data changes). */
const MAX_AGE_DAYS = 30;
/** A probe answer: what's within this many metres of the point. */
const RADIUS = 30;

interface ProbeSet {
  region: string;
  source: string;
  probes: Probe[];
}

// ---------- Where probes come from ----------

/** Reads a region's dump once, keeping a random sample of addresses and streets (reservoir sampling). */
export async function sampleDump(url: string, n: number, signal: AbortSignal): Promise<Probe[]> {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`the dump's server answered ${res.status}`);
  const pool = { house: [] as string[], street: [] as string[] };
  const seen = { house: 0, street: 0 };
  const keep = (kind: "house" | "street", line: string) => {
    const i = seen[kind]++;
    if (pool[kind].length < n) pool[kind].push(line);
    else {
      const j = Math.floor(Math.random() * (i + 1));
      if (j < n) pool[kind][j] = line;
    }
  };
  const unzip = zlib.createZstdDecompress();
  const done = pipeline(Readable.fromWeb(res.body as never), unzip);
  for await (const line of jsonLines(unzip)) {
    // Cheap checks on the raw line; only the lines kept are parsed.
    if (line.includes('"housenumber"')) keep("house", line);
    else if (line.includes('"address_type":"street"') && line.includes('"LineString"')) keep("street", line);
  }
  await done;
  const out: Probe[] = [];
  for (const kind of ["house", "street"] as const)
    for (const line of pool[kind]) {
      try {
        const record = JSON.parse(line) as { type: string; content: unknown };
        for (const p of (Array.isArray(record.content) ? record.content : []) as Record<string, unknown>[]) {
          const osmType = String(p.object_type ?? "");
          const osmId = String(p.object_id ?? "");
          if (!/^[NWR]$/.test(osmType) || !/^\d+$/.test(osmId)) continue;
          if (kind === "house" && typeof p.housenumber === "string" && Array.isArray(p.centroid)) {
            const [lon, lat] = p.centroid as number[];
            out.push({ kind, osmType, osmId, lat, lon, housenumber: p.housenumber });
          } else if (kind === "street" && p.address_type === "street") {
            const g = p.geometry as { type: string; coordinates: number[][] | number[][][] } | undefined;
            const line = g?.type === "LineString" ? (g.coordinates as number[][]) : g?.type === "MultiLineString" ? (g.coordinates as number[][][])[0] : null;
            const name = (p.name as Record<string, string> | undefined)?.name;
            if (!line || line.length < 2 || !name) continue;
            // The middle of a segment, not a vertex: a vertex is often a junction, where another street
            // is just as near.
            const k = Math.floor((line.length - 1) / 2);
            const lon = (line[k][0] + line[k + 1][0]) / 2;
            const lat = (line[k][1] + line[k + 1][1]) / 2;
            out.push({ kind, osmType, osmId, lat, lon, name });
          }
          break;
        }
      } catch {
        // A line that doesn't parse: skipped.
      }
    }
  return out;
}

/** One dump read at a time: they're big. */
let reading: Promise<unknown> = Promise.resolve();

/** A region's probes: kept ones, or picked now from the best source there is (null: none yet). */
export async function probesFor(region: HeldRegion, asking: ProbeTarget, targets: ProbeTarget[]): Promise<ProbeSet | null> {
  const [kept] = await sql<{ source: string; probes: Probe[]; createdAt: Date }[]>`SELECT source, probes, created_at FROM region_probes WHERE region = ${region.id}`;
  if (kept && Date.now() - kept.createdAt.getTime() < MAX_AGE_DAYS * 86_400_000 && kept.source !== `node:${asking.id}`) return { region: region.id, ...kept };

  let probes: Probe[] = [];
  let source = "";
  const [local] = await sql`SELECT 1 FROM regions WHERE id = ${region.id} AND imported_at IS NOT NULL`;
  if (local) {
    probes = await sampleRegion(region.id, KEEP);
    source = "core";
  } else {
    // One of your own nodes holding it (not the one being checked).
    const own = targets.find((t) => t.kind === "own" && t.id !== asking.id && t.regions.some((r) => r.id === region.id));
    if (own) {
      probes = await nodeRequest(own.id, "sample", { region: region.id, n: KEEP }, 60_000);
      source = `node:${own.id}`;
    } else if (asking.kind === "public") {
      // Only community nodes hold it: from the dump (a download as big as the region's).
      const entry = (await catalog()).find((c) => c.id === region.id);
      if (!entry) return null;
      const run = reading.then(() => sampleDump(entry.url, KEEP / 2, AbortSignal.timeout(60 * 60_000)));
      reading = run.catch(() => {});
      console.log(`Reading the ${entry.name} dump once, for the probes of the nodes holding it`);
      probes = await run;
      source = "dump";
    } else return null;
  }
  if (!probes.length) return null;
  await sql`
    INSERT INTO region_probes (region, source, probes) VALUES (${region.id}, ${source}, ${sql.json(probes as never)})
    ON CONFLICT (region) DO UPDATE SET source = excluded.source, probes = excluded.probes, created_at = now()`;
  return { region: region.id, source, probes };
}

// ---------- Asking ----------

const same = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether a reverse answer at the probe's point has the probe's place. */
export function passes(p: Probe, v: ReverseParts): boolean {
  const near = (h: Hit) => (h.distance ?? Infinity) <= 2;
  const isIt = (h: Hit) => h.osmId === p.osmId && h.osmType === p.osmType;
  if (p.kind === "house") return [...v.houses, ...v.pois].some((h) => isIt(h) || (near(h) && same(h.housenumber, p.housenumber)));
  return v.streets.some((h) => isIt(h) || (near(h) && same(h.name, p.name)));
}

const turn = new Map<string, number>();

/** One round: each active node is asked about a few probes of one of its regions. */
export async function probeRound() {
  const targets = probeTargets();
  for (const t of targets) {
    const regions = t.regions.filter((r) => r.features > 0);
    if (!regions.length) continue;
    const i = (turn.get(t.id) ?? 0) % regions.length;
    turn.set(t.id, i + 1);
    const region = regions[i];
    try {
      const set = await probesFor(region, t, targets);
      if (!set) continue;
      // Without house numbers, a node can't answer address probes: streets only.
      const usable = set.probes.filter((p) => p.kind === "street" || region.houseNumbers);
      const picked = [...usable].sort(() => Math.random() - 0.5).slice(0, PER_ROUND);
      let ok = 0;
      let bad = 0;
      for (const p of picked) {
        try {
          const v = await nodeRequest(t.id, "reverse", { regions: [region.id], lat: p.lat, lon: p.lon, radius: RADIUS, layers: ["house", "street"] }, 5000);
          if (v && Array.isArray(v.houses) && Array.isArray(v.pois) && Array.isArray(v.streets) && passes(p, v)) ok++;
          else bad++;
        } catch {
          bad++;
        }
      }
      stats.probed(t.id, ok, bad);
      if (bad) console.log(`Node ${t.name} (${t.id}): ${ok} of ${ok + bad} probes of ${region.id} passed`);
    } catch (e) {
      console.warn(`Node ${t.id}: can't probe ${region.id} (${e instanceof Error ? e.message : e})`);
    }
  }
}

