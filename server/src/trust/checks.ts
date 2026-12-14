// Checks on what a node answers, before the core uses it (docs/distributed.md): the shape, the size,
// each place inside the region it says it's from (and that region one the core asked about), clean
// text. A node is someone else's program: an answer that fails is thrown away, counted against its
// trust score, and the query goes to another holder.

import type { HeldRegion } from "../federation/protocol.ts";

type Box = [number, number, number, number];

/** Places a little outside their region's boxes are fine (borders, rounding); far outside aren't. */
const PAD = 0.5;
const OSM_TYPES = new Set(["N", "W", "R", "X", "P"]);
const TEXT_FIELDS = ["name", "housenumber", "street", "postcode", "district", "city", "county", "state", "layer", "osmKey", "osmValue"] as const;
// Control characters, but tabs and line feeds (some OSM names hold them).
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const inside = (lat: number, lon: number, boxes: Box[]) =>
  boxes.some(([w, s, e, n]) => lat >= s - PAD && lat <= n + PAD && (w <= e ? lon >= w - PAD && lon <= e + PAD : lon >= w - PAD || lon <= e + PAD));

/**
 * Why a list of places from a node can't be used, or null if it can. `regions`: those asked about;
 * `held`: the node's regions as it reported them (their boxes); `max`: the most places expected.
 */
export function badHits(v: unknown, regions: string[], held: HeldRegion[], max: number): string | null {
  if (!Array.isArray(v)) return "not a list of places";
  if (v.length > max) return `${v.length} places, ${max} at most were asked for`;
  const asked = new Set(regions);
  const boxes = new Map(held.map((r) => [r.id, r.boxes]));
  for (const h of v as Record<string, unknown>[]) {
    if (!h || typeof h !== "object" || Array.isArray(h)) return "a place that isn't an object";
    if (typeof h.region !== "string" || !asked.has(h.region)) return `a place from a region not asked about (${String(h.region).slice(0, 40)})`;
    const { lat, lon } = h as { lat: unknown; lon: unknown };
    if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
      return "a place without valid coordinates";
    const b = boxes.get(h.region);
    if (b?.length && !inside(lat, lon, b)) return `a place far outside ${h.region} (${lat.toFixed(3)}, ${lon.toFixed(3)})`;
    if (typeof h.osmType !== "string" || !OSM_TYPES.has(h.osmType) || typeof h.osmId !== "string" || !/^\d{1,20}$/.test(h.osmId)) return "a place without a valid OSM id";
    for (const f of TEXT_FIELDS) {
      const t = h[f];
      if (t === null || t === undefined) continue;
      if (typeof t !== "string" || t.length > 1000 || CONTROL.test(t)) return `a place with an invalid ${f}`;
    }
  }
  return null;
}
