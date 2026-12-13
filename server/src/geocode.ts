// Geocoding: autocomplete (as you type), search (full words, filters), reverse (a point to an address).
//
// This is the core's side: it turns a request into questions for the nodes holding the data
// (backend.ts; the SQL is in node/queries.ts), merges their answers, and keeps what only the core
// knows: synonyms, the blocklist, who may see a private custom place. See docs/distributed.md.
//
// A text query is asked word for word first. A query with a house number then looks for that number
// on the best streets found. Too few results: a trigram search catches typos ("bruxels"). Each step is
// decided on every node's answers together, so several nodes answer as one database would.

import { CUSTOM_REGION, sql } from "./db.ts";
import { normWord, settings, type Format, type Settings } from "./settings.ts";
import { allowedKeys } from "./places.ts";
import { Route, regionsAt, regionsFor } from "./routing.ts";
import { CONTAINING_LAYERS, type Hit, type Scope } from "./node/queries.ts";

export type { Hit } from "./node/queries.ts";

/**
 * Who's asking, for private custom places: an API key's id, null without a key, or "all" (the
 * dashboard's playground, which sees everything).
 */
export type Viewer = string | null | "all";

/**
 * Filled in by find and reverse when given: the regions in the answer, and the dump date of the
 * server that answered for each (the X-GeoPol-Data header; custom places have none).
 */
export interface Trace {
  data?: Map<string, string | null>;
}

function traced(hits: Hit[], route: Route, trace?: Trace) {
  if (trace) trace.data = new Map(hits.filter((h) => h.region !== CUSTOM_REGION).map((h) => [h.region, route.dumpDate(h.region)]));
  return hits;
}

export interface Filters {
  limit?: number;
  /** Favour results near this point. */
  near?: { lat: number; lon: number };
  /** Only these layers (house, street, city…). */
  layers?: string[];
  /** Only these countries (ISO codes, lowercase). */
  countries?: string[];
  /** [west, south, east, north]. */
  bbox?: [number, number, number, number];
  /** OSM tags: "amenity", "amenity:restaurant", "!highway". */
  tags?: string[];
  /** Who's asking (private places); without it, only what any caller may see. */
  viewer?: Viewer;
  trace?: Trace;
}

/** Lowercase, accents off, split into words (letters and digits only, so they're safe in a tsquery). */
export function words(q: string): string[] {
  return (
    q
      .normalize("NFKD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).slice(0, 12);
}

const isHouseNumber = (w: string) => /^\d{1,4}[a-z]?$/.test(w);

// ---------- Synonyms and the blocklist (settings, compiled once per change) ----------

let synonymsFrom: string[][] | null = null;
let synonymMap = new Map<string, string[]>();

/** The other words that mean the same as `w` (Settings → Synonyms). */
function synonymsOf(w: string): string[] {
  const groups = settings().text.synonyms;
  if (groups !== synonymsFrom) {
    synonymsFrom = groups;
    synonymMap = new Map();
    for (const g of groups) for (const word of g) synonymMap.set(word, [...new Set([...(synonymMap.get(word) ?? []), ...g.filter((x) => x !== word)])]);
  }
  return synonymMap.get(w) ?? [];
}

let blockFrom: Settings["blocklist"] | null = null;
let blockIds = new Set<string>();
let blockNames: RegExp[] = [];

/**
 * False for a result the caller may not have: on the blocklist (its OSM id, or a name matching one of
 * the patterns), or a private custom place their key isn't allowed to see.
 */
function allowed(h: Hit, viewer: Viewer = null): boolean {
  if (h.osmType === "X" && viewer !== "all") {
    const keys = allowedKeys(h.osmId);
    if (keys && (viewer === null || !keys.has(viewer))) return false;
  }
  const b = settings().blocklist;
  if (b !== blockFrom) {
    blockFrom = b;
    blockIds = new Set(b.ids);
    blockNames = b.names.map((p) => new RegExp(`^${normWord(p).split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, "u"));
  }
  if (blockIds.size && blockIds.has(`${h.osmType}${h.osmId}`)) return false;
  if (blockNames.length && h.name) {
    const name = normWord(h.name);
    if (blockNames.some((re) => re.test(name))) return false;
  }
  return true;
}

// ---------- Merging the nodes' answers ----------

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/**
 * Ties, broken the same way everywhere (the nodes' SQL does too): by OSM id, as a number, then type.
 * So equal scores come out in the same order whichever server holds the places.
 */
const byOsm = (a: Hit, b: Hit) => a.osmId.length - b.osmId.length || byText(a.osmId, b.osmId) || byText(a.osmType, b.osmType);
const byScore = (a: Hit, b: Hit) => (b.score ?? 0) - (a.score ?? 0) || byOsm(a, b);
const byDistance = (a: Hit, b: Hit) => (a.distance ?? 0) - (b.distance ?? 0) || byOsm(a, b);
/** House numbers: their street's rank, then the shortest number ("16" before "16a"). */
const byStreet = (a: Hit, b: Hit) =>
  (a.streetRank ?? 0) - (b.streetRank ?? 0) ||
  (a.housenumber ?? "").length - (b.housenumber ?? "").length ||
  byText(a.housenumber ?? "", b.housenumber ?? "") ||
  byOsm(a, b);
/** Areas: the smallest layer first, then the smallest area. */
const byArea = (a: Hit, b: Hit) => CONTAINING_LAYERS.indexOf(a.layer) - CONTAINING_LAYERS.indexOf(b.layer) || (a.area ?? 0) - (b.area ?? 0) || byOsm(a, b);

/**
 * Lists from several nodes, each in order already, as one list in that order. One list stays as the
 * node sent it (its database's order, ties included).
 */
function merge(lists: Hit[][], compare: (a: Hit, b: Hit) => number, limit = Infinity): Hit[] {
  return (lists.length === 1 ? lists[0] : lists.flat().sort(compare)).slice(0, limit);
}

/** Metres between two points (equirectangular: plenty at these distances). */
const metres = (a: Hit, b: Hit) => {
  const x = ((b.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180))) * 111_320;
  const y = (b.lat - a.lat) * 110_540;
  return Math.hypot(x, y);
};

/**
 * Same place, said twice: a street cut into segments, a square mapped as a place, an area and a street
 * ("Grand-Place" ×3), a station as a node and a building. Same name less than 300 m apart: one is enough
 * (the first, the best ranked).
 */
function dedupe(hits: Hit[]): Hit[] {
  const kept: Hit[] = [];
  const seen = new Set<string>();
  for (const h of hits) {
    const key = [h.layer === "house" && h.source === "feature" ? "poi" : h.layer, (h.name ?? "").toLowerCase(), h.housenumber, h.street, h.city].join("|");
    if (seen.has(key)) continue;
    const name = h.name?.toLowerCase();
    if (name && !h.housenumber && kept.some((k) => k.name?.toLowerCase() === name && metres(k, h) < 300)) continue;
    seen.add(key);
    kept.push(h);
  }
  return kept;
}

export const limitOf = (requested?: number) => {
  const r = settings().results;
  return Math.max(1, Math.min(requested ?? r.defaultLimit, r.maxLimit));
};

// ---------- Text search ----------

/**
 * Text search. `prefix`: the last word may be unfinished (autocomplete). Every word typed must match
 * somewhere; names count most (see the ranking settings).
 */
export async function find(q: string, f: Filters, prefix: boolean): Promise<Hit[]> {
  const wanted = limitOf(f.limit);
  const all = words(q);
  if (!all.length) return [];
  const typingLast = prefix && !/\s$/.test(q);
  let numbers = all.filter(isHouseNumber);
  let text = all.filter((w) => !isHouseNumber(w));
  // Only numbers: a postcode ("9356", "1000"), not a house number.
  if (!text.length) {
    text = numbers;
    numbers = [];
  }
  // With a house number, look at more streets: the number is then searched on them.
  const limit = numbers.length ? Math.max(wanted, 10) : wanted;
  // A word, or any of its synonyms ("st" → "st | saint"); the one being typed matches as a prefix.
  const one = (w: string, prefixed: boolean, weight: string) => (prefixed ? `${w}:*${weight}` : weight ? `${w}:${weight}` : w);
  const term = (w: string, i: number, weight = "") => {
    const typing = i === text.length - 1 && typingLast;
    const alts = synonymsOf(w);
    return alts.length ? `(${[one(w, typing, weight), ...alts.map((a) => one(a, false, weight))].join(" | ")})` : one(w, typing, weight);
  };
  const ranking = settings().ranking;
  const layers = f.layers?.length ? f.layers : settings().results.layers;
  const scope: Omit<Scope, "regions"> = { layers, countries: f.countries, bbox: f.bbox, tags: f.tags, near: f.near };
  const phrase = text.join(" ");
  // The regions this can be in, and a server for each.
  const route = new Route(regionsFor(f));

  const exact = await route.ask((n, regions) =>
      n.exact({
        ...scope,
        regions,
        tsquery: text.map((w, i) => term(w, i)).join(" & "),
        inName: text.map((w, i) => term(w, i, "A")).join(" & "),
        phrase,
        // One or two letters only search the important places (or around the user): everything else matches.
        short: text.length === 1 && text[0].length < 3,
        limit,
        ranking,
      }),
  );
  let hits = dedupe(exact.flat().sort(byScore));

  // "rue de la loi 16": the number on the streets that matched, in the order the streets ranked.
  if (numbers.length && layers.includes("house")) {
    const streets = hits.filter((h) => h.layer === "street").slice(0, 5);
    if (streets.length) {
      // Asked of the servers holding those streets only.
      const query = { streets: streets.map((s) => ({ name: s.name!, city: s.city })), housenumber: numbers[0], limit };
      const lists = await route.ask((n, regions) => n.houses({ ...query, regions }), streets.map((s) => s.region));
      const houses = merge(lists, byStreet, limit);
      hits = [...houses, ...hits];
    }
  }

  // Typos: nothing (or little) matched word for word. The important places first; the long tail only
  // when none of them is close.
  if (hits.length < Math.min(3, limit)) {
    const fuzzy = (tier: "top" | "tail") => route.ask((n, regions) => n.fuzzy({ ...scope, regions, phrase, tier, limit, ranking }));
    const top = merge(await fuzzy("top"), byScore, limit);
    // A close match among the important places is enough ("marsielle" → Marseille); otherwise look further
    // ("atomiun" → the Atomium, a landmark but not among the most important places).
    const close = top.some((h) => (h.sim ?? 0) >= 0.4);
    if (!close) {
      const tail = merge(await fuzzy("tail"), byScore, limit);
      hits = dedupe([...hits, ...[...top, ...tail].sort(byScore)]);
    } else hits = dedupe([...hits, ...top]);
  }
  return traced(hits.filter((h) => allowed(h, f.viewer)).slice(0, wanted), route, f.trace);
}

// ---------- Reverse ----------

export interface ReverseOptions {
  /** Metres. */
  radius?: number;
  limit?: number;
  layers?: string[];
  viewer?: Viewer;
  trace?: Trace;
}

/**
 * What's at a point: the nearest house number and street within the radius, then the areas the
 * point is in, from the smallest (district) to the country.
 */
export async function reverse(lat: number, lon: number, o: ReverseOptions = {}): Promise<Hit[]> {
  const radius = o.radius ?? settings().results.reverseRadius;
  const layers = o.layers?.length ? o.layers : settings().results.layers;
  // The regions around the point, and a server for each.
  const route = new Route(regionsAt(lat, lon, radius));
  const parts = await route.ask((n, regions) => n.reverse({ lat, lon, radius, layers, regions }));
  // The closer of an address and a named place with a number (a shop at that address), or a custom place.
  const ok = (h: Hit) => allowed(h, o.viewer);
  const house = parts
    .flatMap((p) => [...p.houses, ...p.pois])
    .filter(ok)
    .sort(byDistance)
    .slice(0, 1);
  const streets = merge(
    parts.map((p) => p.streets),
    byDistance,
    1,
  );
  const areas = merge(
    parts.map((p) => p.areas),
    byArea,
  );
  return traced([...house, ...streets.filter(ok), ...areas.filter(ok)].slice(0, o.limit ?? 10), route, o.trace);
}

// ---------- Output ----------

let countryNames = new Map<string, Record<string, string>>();

/** Country names, for labels (reloaded after an import). */
export async function loadCountries() {
  const rows = await sql<{ code: string; names: Record<string, string> }[]>`SELECT code, names FROM countries`;
  countryNames = new Map(rows.map((r) => [r.code, r.names]));
}

function country(code: string | null, lang: string): string | null {
  if (!code) return null;
  const n = countryNames.get(code);
  return n?.[`name:${lang}`] ?? n?.["name:en"] ?? n?.name ?? code.toUpperCase();
}

/** A hit in the requested language: its own name and address parts when the region kept them. */
function localized(h: Hit, lang: string) {
  const i18n = h.addressI18n?.[lang] ?? {};
  const name = (h.names?.[lang] as string | undefined) ?? h.name;
  return {
    name,
    street: i18n.street ?? h.street,
    district: i18n.district ?? h.district,
    city: i18n.city ?? h.city,
    county: i18n.county ?? h.county,
    state: i18n.state ?? h.state,
    country: country(h.countryCode, lang),
  };
}

const AREA_LAYERS = new Set(["city", "county", "state", "country"]);

/** "Rue de la Loi 16, 1000 Bruxelles, Belgique". */
function label(h: Hit, l: ReturnType<typeof localized>): string {
  const streetLine = l.street ? [l.street, h.housenumber].filter(Boolean).join(" ") : null;
  const place = [h.postcode, l.city].filter(Boolean).join(" ");
  const parts = AREA_LAYERS.has(h.layer) ? [l.name, l.state !== l.name ? l.state : null, l.country] : [l.name, streetLine, place || l.district, l.country];
  return [...new Set(parts.filter((p): p is string => !!p))].join(", ");
}

/** GeoPol's own format (/v1/…). */
export function toResults(hits: Hit[], lang: string) {
  return hits.map((h) => {
    const l = localized(h, lang);
    return {
      id: `${h.osmType}${h.osmId}`,
      layer: h.layer,
      label: label(h, l),
      name: l.name,
      address: {
        housenumber: h.housenumber,
        street: l.street,
        postcode: h.postcode,
        district: l.district,
        city: l.city,
        county: l.county,
        state: l.state,
        country: l.country,
        countryCode: h.countryCode?.toUpperCase() ?? null,
      },
      lat: h.lat,
      lon: h.lon,
      extent: h.extent,
      ...(h.distance !== undefined ? { distance: Math.round(h.distance) } : {}),
      osm: { type: h.osmType, id: Number(h.osmId), key: h.osmKey, value: h.osmValue },
      region: h.region,
    };
  });
}

/**
 * /v1/… in the format asked for (?format=, else the default in Settings → Results):
 * GeoPol's own, GeoJSON with GeoPol's fields as properties, Photon's GeoJSON, or a compact list.
 */
export function formatted(hits: Hit[], lang: string, format: Format) {
  if (format === "photon") return toPhoton(hits, lang);
  const results = toResults(hits, lang);
  if (format === "geojson")
    return {
      type: "FeatureCollection",
      features: results.map(({ lat, lon, extent, ...properties }) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lon, lat] },
        // GeoJSON's bbox is west, south, east, north (extent: west, north, east, south).
        ...(extent ? { bbox: [extent[0], extent[3], extent[2], extent[1]] } : {}),
        properties,
      })),
    };
  if (format === "compact") return { results: results.map((r) => ({ id: r.id, layer: r.layer, label: r.label, lat: r.lat, lon: r.lon, ...(r.distance !== undefined ? { distance: r.distance } : {}) })) };
  return { results };
}

/** Photon's GeoJSON (/api, /reverse): what gps, llip, concerts and maps already read. */
export function toPhoton(hits: Hit[], lang: string) {
  return {
    type: "FeatureCollection",
    features: hits.map((h) => {
      const l = localized(h, lang);
      const props: Record<string, unknown> = {
        osm_type: h.osmType,
        osm_id: Number(h.osmId),
        osm_key: h.osmKey,
        osm_value: h.osmValue,
        type: h.layer,
        name: l.name,
        housenumber: h.housenumber,
        street: l.street,
        postcode: h.postcode,
        district: l.district,
        city: l.city,
        county: l.county,
        state: l.state,
        country: l.country,
        countrycode: h.countryCode?.toUpperCase(),
        extent: h.extent,
      };
      for (const k of Object.keys(props)) if (props[k] === null || props[k] === undefined) delete props[k];
      return { type: "Feature", geometry: { type: "Point", coordinates: [h.lon, h.lat] }, properties: props };
    }),
  };
}
