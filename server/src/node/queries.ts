// A node's side of geocoding: the SQL, run on the regions this database holds.
//
// Everything a query needs comes with it (the words already turned into tsqueries, the layers, the
// ranking weights), so a node needs no settings of its own: the core decides what to ask and merges
// what every node answers (geocode.ts). See docs/distributed.md.
//
// Text queries match the features' search vectors in two tiers: the important places (cities,
// districts, landmarks, ~1% of the rows, in their own small index) and the long tail (streets, shops…)
// capped at a few thousand candidates. Benchmarks and the reasoning behind this: docs/spike.md.

import { CUSTOM_REGION, sql, TOP_IMPORTANCE } from "../db.ts";
import { read } from "../replicas.ts";
import type { Sql } from "../db.ts";
import type { Settings } from "../settings.ts";

/** A piece of SQL to nest in a query (postgres.js types fragments by their rows, which don't matter here). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Fragment = any;

export interface Hit {
  id: string;
  source: "feature" | "address";
  layer: string;
  name: string | null;
  names: Record<string, unknown> | null;
  housenumber: string | null;
  street: string | null;
  postcode: string | null;
  district: string | null;
  city: string | null;
  county: string | null;
  state: string | null;
  addressI18n: Record<string, Record<string, string>> | null;
  countryCode: string | null;
  region: string;
  osmType: string;
  osmId: string;
  osmKey: string;
  osmValue: string;
  importance: number;
  lon: number;
  lat: number;
  extent: number[] | null;
  /** Metres from the point given (reverse). */
  distance?: number;
  score?: number;
  /** An area's size, in square degrees (reverse: the smallest area of a layer first). */
  area?: number;
  /** A house number's street, by its rank among the streets asked for (1: the best). */
  streetRank?: number;
  /** How alike the name and the words are (typo search, important places). */
  sim?: number;
}

export type Ranking = Settings["ranking"];

/**
 * The regions a query is about. A server can hold a region without being the one the core picked
 * to answer for it this time (another server holds a fresher copy): it then leaves it out.
 */
export interface Regions {
  regions: string[];
}

/** Where to look. */
export interface Scope extends Regions {
  /** Only these layers (house, street, city…): the request's, or the default ones. */
  layers: string[];
  /** Only these countries (ISO codes, lowercase). */
  countries?: string[];
  /** [west, south, east, north]. */
  bbox?: [number, number, number, number];
  /** OSM tags: "amenity", "amenity:restaurant", "!highway". */
  tags?: string[];
  /** Favour results near this point. */
  near?: { lat: number; lon: number };
}

/** Word for word: every word must match; names count most. */
export interface ExactQuery extends Scope {
  /** Every word (or one of its synonyms), the one being typed as a prefix. */
  tsquery: string;
  /** The same, in the name. */
  inName: string;
  /** The words, joined by spaces. */
  phrase: string;
  /** One word under three letters: only the important places (or those around `near`). */
  short: boolean;
  limit: number;
  ranking: Ranking;
}

/** A house number on streets found before ("rue de la loi 16"). */
export interface HousesQuery extends Regions {
  /** In the order they ranked. */
  streets: { name: string; city: string | null }[];
  housenumber: string;
  limit: number;
}

/** Spelling mistakes: by trigrams, the important places first, then the long tail. */
export interface FuzzyQuery extends Scope {
  phrase: string;
  tier: "top" | "tail";
  limit: number;
  ranking: Ranking;
}

export interface ReverseQuery extends Regions {
  lat: number;
  lon: number;
  /** Metres. */
  radius: number;
  layers: string[];
}

/** What's at a point, each part on its own, for the core to choose from. */
export interface ReverseParts {
  /** The nearest house number (an address). */
  houses: Hit[];
  /** The nearest named place with a house number, or custom place. */
  pois: Hit[];
  streets: Hit[];
  /** Every area the point is in, from the smallest layer to the widest. */
  areas: Hit[];
}

/** The layers of areas a point can be in, from the smallest to the widest. */
export const CONTAINING_LAYERS = ["locality", "district", "city", "county", "state", "country"];

const FEATURE_FIELDS = sql`
  id::text, 'feature' AS source, layer, name, names, housenumber, street, postcode, district, city, county, state, address_i18n,
  country_code, region, osm_type, osm_id::text, osm_key, osm_value, importance, ST_X(centroid) AS lon, ST_Y(centroid) AS lat, extent`;

const ADDRESS_FIELDS = sql`
  a.id::text, 'address' AS source, 'house' AS layer, NULL AS name, NULL::jsonb AS names, a.housenumber, a.street, a.postcode, a.district,
  a.city, a.county, a.state, a.address_i18n, a.country_code, a.region, a.osm_type, a.osm_id::text, a.osm_key, a.osm_value, a.importance,
  ST_X(a.centroid) AS lon, ST_Y(a.centroid) AS lat, NULL::real[] AS extent`;

/** How many matches of the long tail (streets, shops…) are scored at most: common words ("rue") match far more. */
const TAIL_CANDIDATES = 3000;

function filterSql(s: Scope) {
  let out = sql`AND region IN ${sql(s.regions)} AND layer = ANY(${s.layers})`;
  if (s.countries?.length) out = sql`${out} AND country_code = ANY(${s.countries})`;
  if (s.bbox) out = sql`${out} AND centroid && ST_MakeEnvelope(${s.bbox[0]}, ${s.bbox[1]}, ${s.bbox[2]}, ${s.bbox[3]}, 4326)`;
  for (const tag of s.tags ?? []) {
    const not = tag.startsWith("!");
    const [key, value] = tag.replace(/^!/, "").split(":");
    const match = value ? sql`(osm_key = ${key} AND osm_value = ${value})` : sql`osm_key = ${key}`;
    out = not ? sql`${out} AND NOT ${match}` : sql`${out} AND ${match}`;
  }
  return out;
}

function nearBonus(r: Ranking, near?: { lat: number; lon: number }) {
  if (!near || !r.near) return sql``;
  return sql`+ ${r.near}::float8 * exp(-ST_Distance(centroid::geography, ST_SetSRID(ST_MakePoint(${near.lon}, ${near.lat}), 4326)::geography) / ${r.nearKm * 1000}::float8)`;
}

/**
 * Word for word, in both tiers: the important places' best rows, then the long tail's, each in their
 * score order (not merged: the core sorts every node's rows together).
 */
export async function exact(q: ExactQuery): Promise<Hit[]> {
  if (!q.regions.length) return [];
  // The primary, or a read replica that has these regions (replicas.ts).
  return read(q.regions, (db) => exactOn(db, q));
}

async function exactOn(db: Sql, q: ExactQuery): Promise<Hit[]> {
  const { tsquery, inName, phrase, limit, ranking: r, short, near } = q;
  const filters = filterSql(q);
  // Scoring in two stages, so the costly part only runs on a few rows:
  //  1. `base` (importance, every word in the name) + the name-starts-with bonus on the default name;
  //  2. the best few rows get the bonus again on every name they have, in each kept language, punctuation
  //     off ("Rue de la Loi - Wetstraat" is also "Rue de la Loi" in French; "Grand-Place" starts with "grand place").
  const plainOf = (x: Fragment) => sql`regexp_replace(geo_norm(${x}), '[^[:alnum:]]+', ' ', 'g')`;
  const prefixBonus = (names: Fragment) => sql`
    CASE WHEN ${names} LIKE ${"%|" + phrase + "|%"} THEN ${r.prefix * 1.5}::float8
         WHEN ${names} LIKE ${"%|" + phrase + "%"} THEN ${r.prefix}::float8
         WHEN ${names} LIKE ${"% " + phrase + "%"} THEN ${r.prefix / 2}::float8 ELSE 0 END`;
  const base = sql`${r.importance}::float8 * importance
    + CASE WHEN search @@ to_tsquery('simple', ${inName}) THEN ${r.nameMatch}::float8 ELSE 0 END
    ${nearBonus(r, near)}`;
  const cheap = sql`${base} + ${prefixBonus(sql`('|' || ${plainOf(sql`name`)} || '|')`)}`;
  const allNames = sql`('|' || ${plainOf(sql`name`)} || '|' || coalesce((SELECT string_agg(${plainOf(sql`v`)}, '|') FROM jsonb_each_text(names - 'alt') AS e(k, v)), '') || '|')`;
  const shortlist = limit * 5;
  // One or two letters only search the important places (or around the user): everything else matches.
  const around = near ? sql`AND centroid && ST_Expand(ST_SetSRID(ST_MakePoint(${near.lon}, ${near.lat}), 4326), 0.5)` : sql``;
  /** Stage 2 over a shortlist from stage 1. */
  const rescore = (shortlistSql: Fragment) => db<Hit[]>`
    SELECT *, base + ${prefixBonus(allNames)} AS score FROM (${shortlistSql}) s
    ORDER BY score DESC, osm_id::bigint, osm_type LIMIT ${limit * 3}`;

  const [top, tail] = await Promise.all([
    rescore(sql`
      SELECT ${FEATURE_FIELDS}, ${base} AS base
      FROM features, to_tsquery('simple', ${tsquery}) query
      WHERE importance >= ${TOP_IMPORTANCE} AND search @@ query ${filters}
      ORDER BY ${cheap} DESC, features.osm_id, features.osm_type LIMIT ${shortlist}`),
    short && !near
      ? Promise.resolve([] as Hit[])
      : rescore(sql`
      SELECT ${FEATURE_FIELDS}, ${base} AS base
      FROM (
        SELECT * FROM features, to_tsquery('simple', ${tsquery}) query
        WHERE importance < ${TOP_IMPORTANCE} AND search @@ query ${filters} ${short ? around : sql``}
        LIMIT ${TAIL_CANDIDATES}
      ) candidates
      ORDER BY ${cheap} DESC, candidates.osm_id, candidates.osm_type LIMIT ${shortlist}`),
  ]);
  return [...top, ...tail];
}

/** The house number on the streets given, in the order the streets ranked (`streetRank`). */
export async function houses(q: HousesQuery): Promise<Hit[]> {
  if (!q.regions.length) return [];
  // The primary, or a read replica that has these regions (replicas.ts).
  return read(q.regions, (db) => housesOn(db, q));
}

async function housesOn(db: Sql, q: HousesQuery): Promise<Hit[]> {
  return db<Hit[]>`
    SELECT ${ADDRESS_FIELDS}, 2 AS score, s.rank::int AS street_rank
    FROM addresses a
    JOIN unnest(${q.streets.map((s) => s.name)}::text[], ${q.streets.map((s) => s.city ?? "")}::text[]) WITH ORDINALITY AS s(name, city, rank)
      ON geo_norm(a.street) = geo_norm(s.name) AND a.city IS NOT DISTINCT FROM nullif(s.city, '')
    WHERE a.region IN ${sql(q.regions)} AND a.housenumber ILIKE ${q.housenumber + "%"}
    ORDER BY s.rank, length(a.housenumber), a.housenumber, a.osm_id, a.osm_type
    LIMIT ${q.limit}`;
}

/**
 * Typos, by trigrams, best first. The important places (their own small trigram index, with `sim`), or
 * the long tail, within 300 ms only: on millions of names a vague typo can take seconds, and a miss is
 * better than a slow answer.
 */
export async function fuzzy(q: FuzzyQuery): Promise<Hit[]> {
  if (!q.regions.length) return [];
  // The primary, or a read replica that has these regions (replicas.ts).
  return read(q.regions, (db) => fuzzyOn(db, q));
}

async function fuzzyOn(db: Sql, q: FuzzyQuery): Promise<Hit[]> {
  const { phrase, limit, ranking: r } = q;
  const filters = filterSql(q);
  // Spelling: the whole name (similarity) and its best-matching words (word_similarity) together, so
  // neither short names ("Brux" for "bruxels") nor long ones ("Cognat-Lyonne" for "lyonn") win on one
  // measure alone; then half the usual weight of importance (Bruxelles, Lyon, and the Atomium over Atos).
  const fuzzyScore = sql`(similarity(geo_norm(name), ${phrase}) + word_similarity(${phrase}, geo_norm(name))) / 2
    + ${r.importance / 2}::float8 * importance ${nearBonus(r, q.near)}`;
  if (q.tier === "top")
    return db<Hit[]>`
      SELECT ${FEATURE_FIELDS}, ${fuzzyScore} AS score, similarity(geo_norm(name), ${phrase}) AS sim
      FROM features
      WHERE importance >= ${TOP_IMPORTANCE} AND geo_norm(name) % ${phrase} ${filters}
      ORDER BY score DESC, features.osm_id, features.osm_type
      LIMIT ${limit}`;
  return db
    .begin(async (tx) => {
      await tx`SET LOCAL statement_timeout = '300ms'`;
      return tx<Hit[]>`
        SELECT ${FEATURE_FIELDS}, ${fuzzyScore} AS score
        FROM features
        WHERE importance < ${TOP_IMPORTANCE} AND geo_norm(name) % ${phrase} ${filters}
        ORDER BY score DESC, features.osm_id, features.osm_type
        LIMIT ${limit}`;
    })
    .catch(() => [] as Hit[]);
}

/**
 * What's at a point: the nearest house number and street within the radius, and the areas the point
 * is in, from the smallest (district) to the country.
 */
export async function reverse(q: ReverseQuery): Promise<ReverseParts> {
  if (!q.regions.length) return { houses: [], pois: [], streets: [], areas: [] };
  // The primary, or a read replica that has these regions (replicas.ts).
  return read(q.regions, (db) => reverseOn(db, q));
}

async function reverseOn(db: Sql, q: ReverseQuery): Promise<ReverseParts> {
  const { radius, layers, regions } = q;
  const pt = sql`ST_SetSRID(ST_MakePoint(${q.lon}, ${q.lat}), 4326)`;
  const want = (l: string) => layers.includes(l);
  const areaLayers = layers.filter((l) => CONTAINING_LAYERS.includes(l));
  const [houses, pois, streets, areas] = await Promise.all([
    want("house")
      ? db<Hit[]>`
      SELECT * FROM (
        SELECT ${ADDRESS_FIELDS}, ST_Distance(a.centroid::geography, ${pt}::geography) AS distance
        FROM addresses a WHERE a.region IN ${sql(regions)} ORDER BY a.centroid <-> ${pt} LIMIT 5
      ) x WHERE distance <= ${radius} ORDER BY distance, osm_id::bigint, osm_type LIMIT 1`
      : Promise.resolve([] as Hit[]),
    want("house")
      ? db<Hit[]>`
      SELECT * FROM (
        SELECT ${FEATURE_FIELDS}, ST_Distance(centroid::geography, ${pt}::geography) AS distance
        FROM features WHERE region IN ${sql(regions)} AND layer = 'house' AND (housenumber IS NOT NULL OR region = ${CUSTOM_REGION})
        ORDER BY centroid <-> ${pt} LIMIT 5
      ) x WHERE distance <= ${radius} ORDER BY distance, osm_id::bigint, osm_type LIMIT 1`
      : Promise.resolve([] as Hit[]),
    want("street")
      ? db<Hit[]>`
      SELECT * FROM (
        SELECT ${FEATURE_FIELDS}, ST_Distance(geom::geography, ${pt}::geography) AS distance
        FROM features WHERE region IN ${sql(regions)} AND layer = 'street' AND geom IS NOT NULL ORDER BY geom <-> ${pt} LIMIT 10
      ) x WHERE distance <= ${radius} ORDER BY distance, osm_id::bigint, osm_type LIMIT 1`
      : Promise.resolve([] as Hit[]),
    areaLayers.length
      ? db<Hit[]>`
      SELECT ${FEATURE_FIELDS}, 0 AS distance, ST_Area(geom) AS area
      FROM features
      WHERE region IN ${sql(regions)} AND layer = ANY(${areaLayers}) AND geom && ${pt} AND ST_Intersects(geom, ${pt})
      ORDER BY array_position(ARRAY['locality', 'district', 'city', 'county', 'state', 'country'], layer), ST_Area(geom), features.osm_id, features.osm_type`
      : Promise.resolve([] as Hit[]),
  ]);
  return { houses, pois, streets, areas };
}
