// What this database holds: its regions (and their countries), country names, its size. A node tells
// the core when it connects; the core's own dashboard reads the same.

import { availableParallelism, totalmem } from "node:os";
import { sql } from "../db.ts";
import type { Hello } from "../federation/protocol.ts";

export async function holdings(): Promise<Pick<Hello, "capacity" | "regions" | "countries">> {
  const [regions, countries, [size]] = await Promise.all([
    // The countries a region holds, from its own country and state areas (a few rows each, by index).
    sql<{ id: string; name: string; dumpDate: Date | null; importedAt: Date | null; features: number; addresses: number; countries: string[] }[]>`
      SELECT r.id, r.name, r.dump_date, r.imported_at, r.features, r.addresses, array(
        SELECT DISTINCT f.country_code FROM features f
        WHERE f.region = r.id AND f.layer IN ('country', 'state') AND f.country_code IS NOT NULL ORDER BY 1
      ) AS countries
      FROM regions r WHERE r.imported_at IS NOT NULL ORDER BY r.id`,
    sql<{ code: string; names: Record<string, string> }[]>`SELECT code, names FROM countries ORDER BY code`,
    sql<{ bytes: number }[]>`SELECT pg_database_size(current_database())::float8 AS bytes`,
  ]);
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
    })),
    countries,
  };
}
