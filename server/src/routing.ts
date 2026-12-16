// Routing (docs/distributed.md): which regions a request needs, and which server answers for each.
//
// Every server holding regions is a holder: this one (its own database, which also holds the custom
// places) and each active node, with the regions it last reported. A region held by several servers is
// asked of one of them: the freshest dump first (holders more than `maxAgeDays` older only as a
// fallback), then the fastest, or in turns (Settings → nodes). A holder that fails is set aside for
// 30 s (asked last) and its regions asked of the next one, once; after 3 failures in a row it isn't
// asked at all for those 30 s, so requests don't each wait for it to time out. A needed region with no
// holder left is a 503.
//
// Regions held only by suspended or pending nodes aren't served at all: requests simply don't see them.

import { CUSTOM_REGION } from "./db.ts";
import { HttpError } from "./http.ts";
import { settings } from "./settings.ts";
import { local, NodeUnavailable, type Backend } from "./backend.ts";
import { holdings } from "./node/holdings.ts";
import type { HeldRegion } from "./federation/protocol.ts";

/** [west, south, east, north]; west > east crosses the antimeridian. */
type Box = [number, number, number, number];

/** A server that can answer for regions: this one, or a node. */
export interface Holder {
  /** "local", or the node's id. */
  id: string;
  name: string;
  backend: Backend;
  /** Can it answer now (connected and active)? */
  available(): boolean;
  /** Its recent answer time, in ms. */
  latency(): number;
  /** Run by someone else (a community node)? */
  community(): boolean;
}

interface Held {
  holder: Holder;
  region: HeldRegion;
}

interface Region {
  id: string;
  name: string;
  countries: Set<string>;
  /** Empty: anywhere (custom places, or a region that couldn't say). */
  boxes: Box[];
  held: Held[];
}

const holders = new Map<string, { holder: Holder; regions: HeldRegion[] }>();
let regions = new Map<string, Region>();

function rebuild() {
  const next = new Map<string, Region>();
  for (const { holder, regions: held } of holders.values())
    for (const r of held) {
      let region = next.get(r.id);
      if (!region) next.set(r.id, (region = { id: r.id, name: r.name, countries: new Set(), boxes: [], held: [] }));
      region.held.push({ holder, region: r });
      for (const c of r.countries) region.countries.add(c);
      region.boxes.push(...r.boxes);
    }
  regions = next;
}

/** A server's regions, as it last reported them (replacing what it said before). */
export function setHolder(holder: Holder, held: HeldRegion[]) {
  holders.set(holder.id, { holder, regions: held.map((r) => ({ ...r, countries: r.countries ?? [], boxes: r.boxes ?? [] })) });
  rebuild();
}

/** A server that no longer answers for anything (suspended, revoked, forgotten). */
export function dropHolder(id: string) {
  if (holders.delete(id)) rebuild();
}

const LOCAL: Holder = { id: "local", name: "this server", backend: local, available: () => true, latency: () => 0, community: () => false };

const CUSTOM: HeldRegion = { id: CUSTOM_REGION, name: "Custom places", dumpDate: null, importedAt: null, features: 0, addresses: 0, countries: [], boxes: [], bytes: 0, languages: [], houseNumbers: false, autoUpdate: false };

/** This server's own regions, read again from its database (at start, after an import, every minute). */
export async function refreshLocal() {
  const h = await holdings();
  setHolder(LOCAL, [...h.regions, CUSTOM]);
}

/** The regions served (held by this server or an active node), for /v1/status. */
export function servedRegions() {
  return [...regions.values()]
    .filter((r) => r.id !== CUSTOM_REGION)
    .map((r) => {
      const newest = [...r.held].sort((a, b) => (b.region.dumpDate ?? "").localeCompare(a.region.dumpDate ?? ""))[0].region;
      return {
        id: r.id,
        name: r.name,
        dumpDate: newest.dumpDate,
        importedAt: newest.importedAt,
        features: newest.features,
        addresses: newest.addresses,
        holders: r.held.length,
        // Some of its answers may come from a server someone else runs.
        community: r.held.some((h) => h.holder.community()),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- Which regions a request needs ----------

/** Around a region's boxes: places just past its borders (coasts, enclaves). Degrees of latitude. */
const PAD = 0.1;

const lonRanges = (w: number, e: number): [number, number][] => (w <= e ? [[w, e]] : [[w, 180], [-180, e]]);

function overlaps(a: Box, b: Box, pad: number) {
  if (a[1] - pad > b[3] || a[3] + pad < b[1]) return false;
  const padLon = pad / Math.max(Math.cos((((a[1] + a[3]) / 2) * Math.PI) / 180), 0.05);
  return lonRanges(a[0], a[2]).some(([w1, e1]) => lonRanges(b[0], b[2]).some(([w2, e2]) => w1 - padLon <= e2 && w2 <= e1 + padLon));
}

/** The regions a text query can find something in: its countries and its box, if it has them. */
export function regionsFor(f: { countries?: string[]; bbox?: Box }): string[] {
  const out: string[] = [];
  for (const r of regions.values()) {
    if (f.countries?.length && r.countries.size && !f.countries.some((c) => r.countries.has(c))) continue;
    if (f.bbox && r.boxes.length && !r.boxes.some((b) => overlaps(b, f.bbox!, PAD))) continue;
    out.push(r.id);
  }
  return out;
}

/** The regions around a point (reverse geocoding): those whose boxes, widened by the radius, hold it. */
export function regionsAt(lat: number, lon: number, radiusMetres: number): string[] {
  const point: Box = [lon, lat, lon, lat];
  const pad = PAD + radiusMetres / 111_000;
  return [...regions.values()].filter((r) => !r.boxes.length || r.boxes.some((b) => overlaps(b, point, pad))).map((r) => r.id);
}

// ---------- Which holder answers ----------

/** Holders that just failed: until when they're set aside, and how many times in a row they failed. */
const setAside = new Map<string, { until: number; failures: number }>();
/** Failures in a row after which a holder isn't asked at all while set aside. */
const GIVE_UP = 3;

function noteFailure(id: string) {
  const failures = (setAside.get(id)?.failures ?? 0) + 1;
  setAside.set(id, { until: Date.now() + 30_000, failures });
}

const noteAnswer = (id: string) => setAside.delete(id);
let turn = 0;

const time = (h: Held) => (h.region.dumpDate ? Date.parse(h.region.dumpDate) : 0);

/** A region's holders that can answer now, the one to ask first. */
function candidates(r: Region): Held[] {
  const now = Date.now();
  const aside = (h: Held) => (setAside.get(h.holder.id)?.until ?? 0) > now;
  const up = r.held.filter((h) => h.holder.available() && !(aside(h) && setAside.get(h.holder.id)!.failures >= GIVE_UP));
  if (up.length < 2) return up;
  const { maxAgeDays, spread } = settings().nodes;
  const newest = Math.max(...up.map(time));
  const fresh = up.filter((h) => newest - time(h) <= maxAgeDays * 86_400_000);
  const stale = up.filter((h) => !fresh.includes(h)).sort((a, b) => time(b) - time(a));
  fresh.sort((a, b) => a.holder.latency() - b.holder.latency() || a.holder.id.localeCompare(b.holder.id));
  if (spread) {
    const k = turn++ % fresh.length;
    fresh.push(...fresh.splice(0, k));
  }
  const all = [...fresh, ...stale];
  return [...all.filter((h) => !aside(h)), ...all.filter(aside)];
}

const unavailable = (missing: string[]) =>
  new HttpError(503, `Part of the data isn't available right now (${[...new Set(missing)].sort().join(", ")}): try again shortly`);

/**
 * One request's holders: chosen once, so every step of a request (exact, house numbers, typos) asks the
 * same servers, and a holder that failed isn't asked again by the next step.
 */
export class Route {
  private queue = new Map<string, Held[]>();

  constructor(ids: string[]) {
    const down: string[] = [];
    for (const id of ids) {
      const r = regions.get(id);
      if (!r) continue;
      const c = candidates(r);
      if (c.length) this.queue.set(id, c);
      else down.push(id);
    }
    if (down.length) throw unavailable(down);
  }

  /**
   * Asks each holder about its regions (all of the route's, or `only` these), one call per holder, in
   * parallel. A holder that fails: its regions go to their next holder, once.
   */
  async ask<T>(call: (backend: Backend, regions: string[]) => Promise<T>, only?: string[]): Promise<T[]> {
    let pending = only ? [...new Set(only)].filter((r) => this.queue.has(r)) : [...this.queue.keys()];
    const out: T[] = [];
    for (let round = 0; pending.length; round++) {
      const groups = new Map<Holder, string[]>();
      for (const r of pending) {
        const h = this.queue.get(r)![0].holder;
        groups.set(h, [...(groups.get(h) ?? []), r]);
      }
      const failed: string[] = [];
      await Promise.all(
        [...groups].map(async ([holder, ids]) => {
          try {
            out.push(await call(holder.backend, ids));
            noteAnswer(holder.id);
          } catch (e) {
            if (!(e instanceof NodeUnavailable)) throw e;
            noteFailure(holder.id);
            for (const r of ids) this.queue.get(r)!.shift();
            failed.push(...ids);
          }
        }),
      );
      if (!failed.length) break;
      const stranded = failed.filter((r) => !this.queue.get(r)!.length);
      if (stranded.length) throw unavailable(stranded);
      if (round >= 1) throw unavailable(failed);
      pending = failed;
    }
    return out;
  }

  /** The dump date of the holder answering for a region. */
  dumpDate(region: string): string | null {
    return this.queue.get(region)?.[0]?.region.dumpDate ?? null;
  }
}
