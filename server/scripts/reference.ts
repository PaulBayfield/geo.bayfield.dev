// Records the answers to a fixed set of queries, to check that a change to the geocoding (a refactor,
// a new way to reach the data) answers exactly as before:
//
//   npm run reference -- record before.json     (on the old code)
//   npm run reference -- record after.json      (on the new code, same database)
//   npm run reference -- compare before.json after.json
//
// With FEDERATION_PORT set, it's a core that accepts nodes too, and waits for N active ones to be
// connected before asking anything: `record split.json --nodes 1` (docs/distributed.md).
//
// The queries are mostly about Belgium (the region the benchmarks use, docs/spike.md), some about Malta
// and Andorra (tiny regions, for answers merged from several servers), and a few that match
// anywhere; on other regions most simply find nothing, which still compares.

import { readFileSync, writeFileSync } from "node:fs";

type Answer = { query: string; hits: unknown[] } | { query: string; error: string };

const args = process.argv.slice(2);
const nodesAt = args.indexOf("--nodes");
const waitFor = nodesAt >= 0 ? Number(args.splice(nodesAt, 2)[1]) : 0;
const [mode, ...files] = args;

if (mode === "compare" && files.length === 2) {
  const [a, b] = files.map((f) => JSON.parse(readFileSync(f, "utf8")) as Answer[]);
  let different = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const [x, y] = [JSON.stringify(a[i]), JSON.stringify(b[i])];
    if (x === y) continue;
    different++;
    console.log(`\n✗ ${a[i]?.query ?? b[i]?.query}\n  before: ${x?.slice(0, 600)}\n  after:  ${y?.slice(0, 600)}`);
  }
  console.log(different ? `\n${different} of ${a.length} answers differ` : `All ${a.length} answers are the same`);
  process.exit(different ? 1 : 0);
}

if (mode !== "record" || files.length !== 1) {
  console.error("Usage: npm run reference -- record <out.json> [--nodes N] | compare <before.json> <after.json>");
  process.exit(1);
}

const { sql } = await import("../src/db.ts");
const { loadSettings } = await import("../src/settings.ts");
const { loadRestrictions } = await import("../src/places.ts");
const { loadCountries, find, reverse } = await import("../src/geocode.ts");
await loadSettings();
await loadRestrictions();
await loadCountries();
const { refreshLocal } = await import("../src/routing.ts");
await refreshLocal();
if (process.env.FEDERATION_PORT) {
  const { startFederation, activeConnections } = await import("../src/federation/server.ts");
  console.log(`Accepting nodes; CORE_FINGERPRINT=${await startFederation()}`);
  const until = Date.now() + 120_000;
  while (activeConnections() < waitFor) {
    if (Date.now() > until) throw new Error(`Only ${activeConnections()} of ${waitFor} nodes connected within 2 minutes`);
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log(`${activeConnections()} active nodes connected`);
}

const brussels = { lat: 50.8467, lon: 4.3525 };
const texts = [
  "bruxelles", "brux", "br", "b", "brussel", "brussels", "antwerpen", "anvers", "liege", "gent", "gand",
  "grand place", "grand-place", "rue de la loi", "rue de la loi 16", "rue de la loi 16 bruxelles", "wetstraat 16",
  "avenue louise 200", "chaussee de waterloo", "1000", "9356", "1000 bruxelles", "st gilles", "saint-gilles",
  "atomium", "atomiun", "bruxels", "marsielle", "manneken pis", "gare du midi", "gare centrale", "zuidstation",
  "universite libre", "rue", "restaurant", "pharmacie", "ixelles", "uccle", "namur", "brugge", "bruges",
  "oostende", "a", "ab", "zz", "xqzv", "paris", "berlin", "rue neuve", "place flagey", "flagey",
  // Malta and Andorra: small regions, handy to test answers merged from several servers.
  "valletta", "valetta", "sliema", "triq il merkanti", "triq il merkanti 12", "mdina", "andorra", "andorra la vella",
  "escaldes", "avinguda meritxell 20", "hotel", "church", "pizza", "st julians", "saint julian",
];
const queries: [string, () => Promise<unknown[]>][] = [];
for (const t of texts) {
  queries.push([`autocomplete ${t}`, () => find(t, {}, true)]);
  queries.push([`search ${t}`, () => find(t, {}, false)]);
}
for (const t of ["bru", "rue de la", "gare", "a", "pharm", "rue de la loi 1"]) {
  queries.push([`autocomplete ${t} near Brussels`, () => find(t, { near: brussels }, true)]);
}
for (const t of ["bruxelles", "rue de la loi", "gare"]) {
  queries.push([`search ${t} limit 20`, () => find(t, { limit: 20 }, false)]);
  queries.push([`search ${t} layers city,street`, () => find(t, { layers: ["city", "street"] }, false)]);
  queries.push([`search ${t} countries be`, () => find(t, { countries: ["be"] }, false)]);
  queries.push([`search ${t} countries fr`, () => find(t, { countries: ["fr"] }, false)]);
  queries.push([`search ${t} bbox Brussels`, () => find(t, { bbox: [4.24, 50.76, 4.48, 50.92] }, false)]);
  queries.push([`search ${t} tags railway`, () => find(t, { tags: ["railway"] }, false)]);
  queries.push([`search ${t} tags !highway`, () => find(t, { tags: ["!highway"] }, false)]);
  queries.push([`search ${t} as a key`, () => find(t, { viewer: "some-key" }, false)]);
  queries.push([`search ${t} as the playground`, () => find(t, { viewer: "all" }, false)]);
}
const points: [string, number, number][] = [
  ["Grand-Place", 50.8467, 4.3525],
  ["Rue de la Loi", 50.8455, 4.3700],
  ["Antwerp station", 51.2172, 4.4211],
  ["Liège", 50.6326, 5.5797],
  ["Ardennes forest", 50.0500, 5.5000],
  ["North Sea", 51.6000, 2.5000],
  ["Paris", 48.8566, 2.3522],
  ["Atlantic", 0, -30],
  ["Valletta", 35.8989, 14.5146],
  ["Andorra la Vella", 42.5063, 1.5218],
];
for (const [name, lat, lon] of points) {
  queries.push([`reverse ${name}`, () => reverse(lat, lon)]);
  queries.push([`reverse ${name} radius 2000 limit 20`, () => reverse(lat, lon, { radius: 2000, limit: 20 })]);
  queries.push([`reverse ${name} layers street,city`, () => reverse(lat, lon, { layers: ["street", "city"] })]);
  queries.push([`reverse ${name} layers house`, () => reverse(lat, lon, { layers: ["house"] })]);
  queries.push([`reverse ${name} as the playground`, () => reverse(lat, lon, { viewer: "all" })]);
}

// Only what the API shows (not the row id: each database numbers its rows), plus the score and
// distance (the order's reasons).
const pick = (h: Record<string, unknown>) => {
  const { layer, name, housenumber, street, city, countryCode, region, osmType, osmId, lat, lon, score, distance } = h;
  return { layer, name, housenumber, street, city, countryCode, region, osmType, osmId, lat, lon, score, distance };
};

const answers: Answer[] = [];
const started = Date.now();
for (const [query, run] of queries) {
  try {
    answers.push({ query, hits: (await run()).map((h) => pick(h as Record<string, unknown>)) });
  } catch (e) {
    answers.push({ query, error: e instanceof Error ? e.message : String(e) });
  }
}
writeFileSync(files[0], JSON.stringify(answers, null, 1));
const found = answers.filter((a) => "hits" in a && a.hits.length).length;
console.log(`${answers.length} queries (${found} with results) in ${((Date.now() - started) / 1000).toFixed(1)} s → ${files[0]}`);
await sql.end();
process.exit(0);
