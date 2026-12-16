// What this database holds: its regions (and their countries), country names, its size. A node tells
// the core when it connects; the core's own dashboard reads the same.

import { availableParallelism, totalmem } from "node:os";
import { sql } from "../db.ts";
import type { Holdings } from "../federation/protocol.ts";
import { regionSizes } from "../import/run.ts";
import { noteImports } from "../replicas.ts";

export async function holdings(): Promise<Holdings> {
  const [regions, countries, [size], sizes] = await Promise.all([
    // The countries a region holds, from its own country and state areas (a few rows each, by index).
    // Coverage: the boxes of its states (a few rows, by index), else of its country; a region with
    // neither (rare) is measured over every place, once per check.
    sql<{
      id: string; name: string; dumpDate: Date | null; importedAt: Date | null; features: number; addresses: number;
      languages: string[]; houseNumbers: boolean; autoUpdate: boolean; countries: string[]; extents: number[][] | null;
    }[]>`
      SELECT r.id, r.name, r.dump_date, r.imported_at, r.features, r.addresses, r.languages, r.house_numbers, r.auto_update, array(
        SELECT DISTINCT f.country_code FROM features f
        WHERE f.region = r.id AND f.layer IN ('country', 'state') AND f.country_code IS NOT NULL ORDER BY 1
      ) AS countries, coalesce(
        (SELECT json_agg(f.extent) FROM features f WHERE f.region = r.id AND f.layer = 'state' AND f.extent IS NOT NULL),
        (SELECT json_agg(f.extent) FROM features f WHERE f.region = r.id AND f.layer = 'country' AND f.extent IS NOT NULL),
        (SELECT json_build_array(json_build_array(ST_XMin(e), ST_YMax(e), ST_XMax(e), ST_YMin(e)))
         FROM (SELECT ST_Extent(f.centroid) AS e FROM features f WHERE f.region = r.id) x WHERE e IS NOT NULL)
      ) AS extents
      FROM regions r WHERE r.imported_at IS NOT NULL ORDER BY r.id`,
    sql<{ code: string; names: Record<string, string> }[]>`SELECT code, names FROM countries ORDER BY code`,
    sql<{ bytes: number }[]>`SELECT pg_database_size(current_database())::float8 AS bytes`,
    regionSizes(),
  ]);
  // A region just imported is read from replicas only once they have it.
  await noteImports(regions.map((r) => ({ id: r.id, importedAt: r.importedAt?.toISOString() ?? null })));
  return {
    capacity: { cpus: availableParallelism(), memoryBytes: totalmem(), databaseBytes: size.bytes },
    regions: regions.map((r) => ({
      id: r.id,
      name: r.name,
      dumpDate: r.dumpDate?.toISOString() ?? null,
      importedAt: r.importedAt?.toISOString() ?? null,
      features: r.features,
      addresses: r.addresses,
      countries: r.countries,
      // Photon's extent is [west, north, east, south].
      boxes: (r.extents ?? []).filter((e) => e?.length === 4).map(([w, n, e, s]) => [w, s, e, n] as [number, number, number, number]),
      bytes: sizes[r.id] ?? 0,
      languages: r.languages,
      houseNumbers: r.houseNumbers,
      autoUpdate: r.autoUpdate,
    })),
    countries,
  };
}
