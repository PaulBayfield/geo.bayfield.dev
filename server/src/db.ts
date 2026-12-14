// PostgreSQL + PostGIS connection and schema migrations.
//
// Columns are snake_case in the database and camelCase in JS (postgres.camel transform).
//
// The geocoding data (features, addresses) is partitioned by region: a region is imported into a
// table of its own, indexed, then attached in one quick step (see import/run.ts). Updating a region
// never slows the others down, and removing one is a DROP TABLE.

import postgres from "postgres";
import { DATABASE_URL } from "./config.ts";

export const sql = postgres(DATABASE_URL, {
  max: Number(process.env.DATABASE_POOL_MAX ?? 10),
  idle_timeout: 60,
  onnotice: () => {},
  transform: postgres.camel,
});

export type Sql = typeof sql;

/** Layers, from the most precise to the widest (Photon's address_type). */
export const LAYERS = ["house", "street", "locality", "district", "city", "county", "state", "country", "other"] as const;
export type Layer = (typeof LAYERS)[number];

/** The region custom places belong to (their own partition, never imported or removed with a region). */
export const CUSTOM_REGION = "custom";

/** Places at least this important (cities, districts, landmarks: ~1% of features) get their own small search index. */
export const TOP_IMPORTANCE = 0.15;

/**
 * The indexes of a region's tables, built after its rows are in (much faster than row by row).
 * The parents carry the same definitions, so attaching a region's tables adopts them as they are.
 */
export function regionIndexes(features: string, addresses: string): string {
  return `
    CREATE INDEX ON ${features} USING gin (search);
    CREATE INDEX ON ${features} USING gin (search) WHERE importance >= ${TOP_IMPORTANCE};
    CREATE INDEX ON ${features} USING gin (geo_norm(name) gin_trgm_ops);
    CREATE INDEX ON ${features} USING gin (geo_norm(name) gin_trgm_ops) WHERE importance >= ${TOP_IMPORTANCE};
    CREATE INDEX ON ${features} USING gist (centroid);
    CREATE INDEX ON ${features} USING gist (geom) WHERE geom IS NOT NULL;
    CREATE INDEX ON ${features} (layer);
    CREATE INDEX ON ${addresses} USING gist (centroid);
    CREATE INDEX ON ${addresses} (geo_norm(street), housenumber);
  `;
}

const MIGRATIONS: string[] = [
  /* 1: initial schema */ `
  CREATE EXTENSION IF NOT EXISTS postgis;
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  CREATE EXTENSION IF NOT EXISTS unaccent;

  -- unaccent() isn't IMMUTABLE (its dictionary could change), so it can't go in an index or a generated
  -- column as is. This wrapper pins the dictionary, which makes it safe to declare IMMUTABLE.
  CREATE FUNCTION geo_norm(text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
    RETURN lower(public.unaccent('public.unaccent'::regdictionary, $1));

  -- ---------- Accounts (the dashboard) ----------

  CREATE TABLE users (
    id text PRIMARY KEY,
    name text NOT NULL DEFAULT '',
    email text UNIQUE,
    oidc_sub text UNIQUE,
    role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    created_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz
  );

  CREATE TABLE sessions (
    id text PRIMARY KEY,
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    method text NOT NULL,
    user_agent text NOT NULL DEFAULT '',
    ip text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE oidc_states (
    state text PRIMARY KEY,
    verifier text NOT NULL,
    nonce text NOT NULL,
    expires_at timestamptz NOT NULL
  );

  -- ---------- The service: settings, API keys, usage ----------

  -- Everything set in the dashboard, one row per setting (see settings.ts for the keys and defaults).
  CREATE TABLE settings (
    key text PRIMARY KEY,
    value jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  );

  -- Only the SHA-256 of a key is stored; the key itself is shown once, when it's created.
  CREATE TABLE api_keys (
    id text PRIMARY KEY,
    name text NOT NULL,
    -- The key's first characters, to tell keys apart in the dashboard ("geo_Ab3d…").
    prefix text NOT NULL,
    key_hash text NOT NULL UNIQUE,
    -- Endpoints the key may call (autocomplete, search, reverse, photon); empty: all of them.
    scopes text[] NOT NULL DEFAULT '{}',
    -- Requests per minute, and per day; null: no limit of its own (the global limits still apply).
    rate_per_minute integer,
    daily_quota integer,
    -- Websites (Origin) and IP addresses allowed to use the key; empty: any.
    origins text[] NOT NULL DEFAULT '{}',
    ips text[] NOT NULL DEFAULT '{}',
    expires_at timestamptz,
    disabled boolean NOT NULL DEFAULT false,
    created_by text REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz
  );

  -- Requests per day, key (empty: without a key) and endpoint.
  CREATE TABLE api_usage (
    day date NOT NULL,
    key_id text NOT NULL DEFAULT '',
    endpoint text NOT NULL,
    requests integer NOT NULL DEFAULT 0,
    errors integer NOT NULL DEFAULT 0,
    PRIMARY KEY (day, key_id, endpoint)
  );

  -- ---------- Regions and their imports ----------

  -- A region: one Photon dump (a country, a group of them, or a whole continent).
  CREATE TABLE regions (
    id text PRIMARY KEY,
    name text NOT NULL,
    path text NOT NULL,
    source_url text NOT NULL,
    dump_date timestamptz,
    imported_at timestamptz,
    features integer NOT NULL DEFAULT 0,
    addresses integer NOT NULL DEFAULT 0,
    languages text[] NOT NULL DEFAULT '{}',
    house_numbers boolean NOT NULL DEFAULT true,
    auto_update boolean NOT NULL DEFAULT true
  );

  CREATE TABLE jobs (
    id bigserial PRIMARY KEY,
    region text NOT NULL,
    name text NOT NULL,
    path text NOT NULL,
    action text NOT NULL CHECK (action IN ('install', 'update')),
    status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
    options jsonb NOT NULL DEFAULT '{}',
    progress jsonb NOT NULL DEFAULT '{}',
    error text,
    created_by text REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    started_at timestamptz,
    finished_at timestamptz
  );
  CREATE INDEX jobs_recent ON jobs(created_at DESC);

  -- Country names in every language, from the dumps' CountryInfo line (labels, filters).
  CREATE TABLE countries (
    code text PRIMARY KEY,
    names jsonb NOT NULL
  );

  -- ---------- Geocoding data, partitioned by region ----------

  -- Named things: countries, states, cities, districts, localities, streets, points of interest.
  CREATE TABLE features (
    id bigint NOT NULL,
    region text NOT NULL,
    osm_type char(1) NOT NULL,
    osm_id bigint NOT NULL,
    osm_key text NOT NULL,
    osm_value text NOT NULL,
    layer text NOT NULL,
    importance real NOT NULL DEFAULT 0,
    country_code text,
    name text NOT NULL,
    -- {"fr": "...", "en": "...", "alt": ["...", ...]}, only the languages kept for the region.
    names jsonb NOT NULL DEFAULT '{}',
    housenumber text,
    street text,
    postcode text,
    district text,
    city text,
    county text,
    state text,
    -- The address parts in the kept languages: {"fr": {"city": "...", ...}, ...}
    address_i18n jsonb NOT NULL DEFAULT '{}',
    extra jsonb NOT NULL DEFAULT '{}',
    centroid geometry(Point, 4326) NOT NULL,
    -- [west, north, east, south], as Photon's "extent"
    extent real[],
    -- Lines and areas, for streets and administrative areas only (reverse geocoding, containment).
    geom geometry(Geometry, 4326),
    -- Everything a query can match: names in every kept language (A), the street (B), the area (C).
    search tsvector GENERATED ALWAYS AS (
      setweight(to_tsvector('simple', geo_norm(name || ' ' || (jsonb_path_query_array(names, '$.*') #>> '{}'))), 'A') ||
      setweight(to_tsvector('simple', geo_norm(coalesce(street, '') || ' ' || coalesce(housenumber, '') || ' ' || coalesce(postcode, ''))), 'B') ||
      setweight(to_tsvector('simple', geo_norm(coalesce(district, '') || ' ' || coalesce(city, '') || ' ' || coalesce(county, '') || ' ' || coalesce(state, ''))), 'C')
    ) STORED
  ) PARTITION BY LIST (region);

  -- House numbers without a name of their own: most of the data, only searched when a query has a number.
  CREATE TABLE addresses (
    id bigint NOT NULL,
    region text NOT NULL,
    osm_type char(1) NOT NULL,
    osm_id bigint NOT NULL,
    osm_key text NOT NULL,
    osm_value text NOT NULL,
    importance real NOT NULL DEFAULT 0,
    country_code text,
    housenumber text NOT NULL,
    street text,
    postcode text,
    district text,
    city text,
    county text,
    state text,
    address_i18n jsonb NOT NULL DEFAULT '{}',
    centroid geometry(Point, 4326) NOT NULL
  ) PARTITION BY LIST (region);

  -- The parents' partitioned indexes: the same definitions as each region's (see regionIndexes).
  ${regionIndexes("features", "addresses")}
  `,
  /* 2: typo search in two tiers too: the important places' names in a small trigram index of their own */ `
  CREATE INDEX features_name_trgm_top ON features USING gin (geo_norm(name) gin_trgm_ops) WHERE importance >= ${TOP_IMPORTANCE};
  `,
  /* 3: custom places, added in the dashboard: a partition of their own (region "custom", OSM type "X"),
        so search, typo search and reverse geocoding find them like any imported place, and region
        imports and removals never touch them. The partition adopts the parent's indexes. */ `
  CREATE SEQUENCE custom_places_seq;
  CREATE TABLE features_custom PARTITION OF features FOR VALUES IN ('${CUSTOM_REGION}');
  `,
  /* each device picks how long it stays signed in without activity */ `
  ALTER TABLE sessions ADD COLUMN idle_days integer NOT NULL DEFAULT 30;
  `,
  /* requests refused for the caller's own doing (400, 401, 403, 429…) counted apart from server errors.
     Until now both were "errors", while the server's own failures were also logged: what's counted so
     far is taken as refused. */ `
  ALTER TABLE api_usage ADD COLUMN rejected integer NOT NULL DEFAULT 0;
  UPDATE api_usage SET rejected = errors, errors = 0;
  `,
  /* several servers (docs/distributed.md): each server's own identity for the link between them, and on
     the core, the nodes that connected */ `
  -- This server's ML-DSA-65 key (PKCS #8, PEM) and self-signed certificate (DER): one row, made on first use.
  CREATE TABLE identity (
    one boolean PRIMARY KEY DEFAULT true CHECK (one),
    private_key text NOT NULL,
    certificate bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );

  -- Nodes, known by their certificate's fingerprint. A node that connects for the first time is pending;
  -- only active ones answer queries. A revoked one stays, so its key can't ask again.
  CREATE TABLE nodes (
    id text PRIMARY KEY,
    name text NOT NULL,
    fingerprint text NOT NULL UNIQUE,
    certificate bytea NOT NULL,
    kind text NOT NULL DEFAULT 'public' CHECK (kind IN ('own', 'public')),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended', 'revoked')),
    contact text NOT NULL DEFAULT '',
    version text NOT NULL DEFAULT '',
    protocol integer NOT NULL DEFAULT 0,
    -- What it said when it last connected: CPUs, memory, database size; the regions it holds.
    capacity jsonb NOT NULL DEFAULT '{}',
    regions jsonb NOT NULL DEFAULT '[]',
    address text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    approved_at timestamptz,
    approved_by text REFERENCES users(id) ON DELETE SET NULL,
    last_seen_at timestamptz
  );
  `,
  /* imports run on the server they're for: this one (null) or a node */ `
  ALTER TABLE jobs ADD COLUMN node_id text;
  `,
  /* nodes join with invite codes; an admin picks which of a node's regions it serves */ `
  -- An invite code is shown once; only the SHA-256 of its secret is kept. One use each.
  CREATE TABLE node_invites (
    id text PRIMARY KEY,
    secret_hash text NOT NULL UNIQUE,
    kind text NOT NULL DEFAULT 'public' CHECK (kind IN ('own', 'public')),
    note text NOT NULL DEFAULT '',
    created_by text REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    used_by text
  );
  ALTER TABLE nodes ADD COLUMN disabled_regions text[] NOT NULL DEFAULT '{}';
  ALTER TABLE nodes ADD COLUMN invite_id text;
  `,
  /* each node's trust score (docs/distributed.md): what's measured, per day; the score and its parts;
     the probes, known places to ask about, per region */ `
  CREATE TABLE node_stats (
    node_id text NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    day date NOT NULL DEFAULT current_date,
    requests integer NOT NULL DEFAULT 0,
    failures integer NOT NULL DEFAULT 0,
    invalid integer NOT NULL DEFAULT 0,
    -- Answer times: how many under 25, 50, 100, 150, 250, 500, 1000, 2000 ms, and over.
    latency integer[] NOT NULL DEFAULT '{0,0,0,0,0,0,0,0,0}',
    up_seconds integer NOT NULL DEFAULT 0,
    expected_seconds integer NOT NULL DEFAULT 0,
    probes_ok integer NOT NULL DEFAULT 0,
    probes_failed integer NOT NULL DEFAULT 0,
    -- The day's last score.
    score integer,
    PRIMARY KEY (node_id, day)
  );
  ALTER TABLE nodes ADD COLUMN score integer;
  ALTER TABLE nodes ADD COLUMN score_parts jsonb NOT NULL DEFAULT '{}';
  ALTER TABLE nodes ADD COLUMN status_reason text;
  CREATE TABLE region_probes (
    region text PRIMARY KEY,
    -- Where they come from: this server's copy, one of your own nodes', or the dump itself.
    source text NOT NULL,
    dump_date timestamptz,
    probes jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  `,
];

export async function migrate() {
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(4242030)`;
    await tx`CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
    const [{ v }] = await tx<{ v: number }[]>`SELECT coalesce(max(version), 0)::int AS v FROM schema_migrations`;
    for (let i = v; i < MIGRATIONS.length; i++) {
      await tx.unsafe(MIGRATIONS[i]);
      await tx`INSERT INTO schema_migrations (version) VALUES (${i + 1})`;
      console.log(`Database migrated to version ${i + 1}`);
    }
  });
}
