// Probes: places picked at random from a copy of a region (an address, or a point on a street), with
// what a server holding the same data must answer when asked what's there (trust/probes.ts). This
// server's database or one of your own nodes' gives them; the core asks other holders about them.

import { sql } from "../db.ts";

export interface Probe {
  kind: "house" | "street";
  osmType: string;
  osmId: string;
  lat: number;
  lon: number;
  housenumber?: string;
  /** The street's name. */
  name?: string;
}

/** Up to n probes from this database's copy of a region, half addresses and half streets. */
export async function sampleRegion(region: string, n: number): Promise<Probe[]> {
  const count = Math.max(1, Math.min(500, Math.floor(n)));
  const [r] = await sql<{ features: number; addresses: number }[]>`SELECT features, addresses FROM regions WHERE id = ${region}`;
  if (!r) return [];
  // A Bernoulli sample first (a share of the rows, about 20 times what's needed), so a big region
  // isn't sorted whole.
  const pct = (rows: number, want: number) => Math.min(100, Math.max(0.0001, (100 * want * 20) / Math.max(1, rows)));
  const half = Math.ceil(count / 2);
  const [houses, streets] = await Promise.all([
    r.addresses
      ? sql<Probe[]>`
          SELECT 'house' AS kind, osm_type, osm_id::text, housenumber, ST_Y(centroid) AS lat, ST_X(centroid) AS lon
          FROM addresses TABLESAMPLE BERNOULLI (${pct(r.addresses, half)}) WHERE region = ${region} ORDER BY random() LIMIT ${half}`
      : Promise.resolve([] as Probe[]),
    sql<Probe[]>`
      SELECT 'street' AS kind, osm_type, osm_id::text, name, ST_Y(p) AS lat, ST_X(p) AS lon
      FROM (
        -- Halfway along the street (not a vertex: a vertex is often a junction, where another street
        -- is just as near).
        SELECT osm_type, osm_id, name, ST_LineInterpolatePoint(ST_GeometryN(ST_LineMerge(geom), 1), 0.5) AS p
        FROM features TABLESAMPLE BERNOULLI (${pct(r.features / 10, count)})
        WHERE region = ${region} AND layer = 'street' AND name IS NOT NULL
          AND GeometryType(geom) IN ('LINESTRING', 'MULTILINESTRING')
        ORDER BY random() LIMIT ${count}
      ) s`,
  ]);
  return [...houses, ...streets].slice(0, count).map((p) => ({ ...p, housenumber: p.housenumber ?? undefined, name: p.name ?? undefined }));
}
