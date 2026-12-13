# Distributed GeoPol: a core and nodes

**Status: plan.** Step 1 is done: the SQL a node runs is in `server/src/node/queries.ts`, the core's
merging in `server/src/geocode.ts`, and `server/src/backend.ts` has the one backend there is so far
(the local database). Nothing else below exists yet.

One server can't always hold every region: the imported data and its indexes take a lot of disk, and
answering takes CPU and memory. This plan spreads regions across several servers ("nodes") behind one
"core" that receives every request, asks the nodes that hold what the request needs, and merges their
answers. France can live on one server and Germany on another; a busy region can live on two.

## Decisions

- **No copying between servers.** A node gets a region by downloading the dump from GraphHopper and
  importing it itself, as today. No database replication between nodes (optional read replicas
  *inside* a node are the last step, see below).
- **A region can have several holders**, with different dump dates. Each request uses one holder per
  region, so the same results never come back twice.
- **The core is also a node.** It always holds custom places, and can hold any region.
- **A region with no reachable holder: 503.** Only for requests that need that region. A node you
  suspended (or that the trust score suspended) is different: its regions are *not served*, as if
  uninstalled, and requests that don't need them keep working.
- **Every node has a trust score**, your own included.
- **Post-quantum cryptography only** between nodes and the core: ML-KEM-768 and ML-DSA-65, no
  Ed25519, no X25519.
- **Public nodes**: anyone can run a node and ask to join; it serves nothing until an admin approves it.

## Roles

One image, chosen with `GEOPOL_ROLE`:

| Role | What it runs |
|---|---|
| `core` (default) | The public API (`/v1`, `/api`, `/reverse`), access checks, API keys, usage, cache, dashboard, settings, jobs; the router and merger; **and a local node in the same process** (no network hop) |
| `node` | PostGIS and the node process: answers the core's queries on its regions, runs imports the core sends. No dashboard, no sign-in, no open port |

Both run the same migrations: tables a role doesn't use stay empty.

What stays on the core and never reaches a node: API keys and their ids, client IPs, users and
sessions, the blocklist, custom places (and which keys see private ones). For a node below the
trust threshold, `near` is rounded to about 1 km.

## Link between nodes and the core

The node connects to the core (outbound), so it can sit behind NAT and opens no port.

- **Transport**: a WebSocket over TLS 1.3, on a dedicated core port (e.g. 8841), reached directly or
  through a TLS-passthrough proxy (a TLS-terminating proxy would replace the algorithms below).
  - Key exchange: **ML-KEM-768 only** (`ecdhCurve: "MLKEM768"`, `minVersion: "TLSv1.3"`).
  - Core identity: an **ML-DSA-65** certificate of its own; nodes pin its SHA-384 fingerprint, given
    in the invite code.
  - Node identity: an **ML-DSA-65** key pair made on first start, presented as a client certificate
    (mutual TLS); the core pins its fingerprint when the node is approved.
  - Checked: Node 24.14 / OpenSSL 3.5 negotiates this (ML-DSA-65 certificate, MLKEM768 as the only
    group). Both roles refuse to start without ML-DSA and ML-KEM support.
- **Messages**: JSON, request/response with ids (many in flight on one connection).
  - core → node: `find.exact`, `find.houses`, `find.fuzzy`, `reverse`, `import`, `cancel`, `remove`,
    `stats`. A query carries everything it needs (the words already turned into tsqueries with their
    synonyms, the layers, the ranking weights), so nodes keep no settings: nothing to sync.
  - node → core: `hello` (protocol and app version, capacity: disk, CPU, RAM; regions held with dump
    date and row counts; their countries), `progress`, `heartbeat` (every 10 s).
- Incompatible protocol versions are refused at `hello`.

Still classical, outside this plan: the public HTTPS certificate (public CAs don't issue ML-DSA
certificates yet; the key exchange can be post-quantum if the proxy allows it) and Authentik's tokens
(RS256). SHA-256 for API key hashes stays: hashes aren't meaningfully weakened by quantum computers.

## Answering a request

1. Access checks and the response cache, unchanged.
2. **Routing**: `countries=`, `bbox=` or the reverse point, against each region's coverage outline,
   give the regions needed (no filter: all of them). For each region, one holder:
   1. eligible: connected, ready, trust score above the threshold;
   2. the newest dump, as long as older holders are within the maximum age (a setting, e.g. 14 days;
      beyond it a holder is only a fallback);
   3. then the best trust score, then the lowest latency (or spread the load: a setting).
   - A holder failing or timing out: retried once on the next eligible holder.
   - A needed region with no holder left: **503** with `Retry-After` and the regions in the body.
     Heartbeats tell the core a node is down before any request waits on it.
3. `find.exact` on the chosen holders, in parallel; the results merged by score and deduplicated.
   Scores are per row (importance, name match, prefix bonus, distance), so merging them gives the
   order a single server would.
4. A house number in the query: `find.houses` only on the holders of the top five streets.
5. Fewer than three results: `find.fuzzy` (decided on the merged results, as today).
6. Blocklist, private places, formatting, cache: on the core.
7. **Reverse**: the closest address and the closest street across holders; areas merged and sorted by
   layer, then by area (holders return `ST_Area`). Routing by point usually means one holder.

Responses say which data answered: `X-GeoPol-Data: europe-france=2026-12-07`. `/v1/status` lists the
holders of each region.

## Imports

- Installing a region: pick the node (suggested: the most free disk among nodes allowed to host it).
- The core sends the job; the node runs the existing import (download, COPY, indexes, attach) and
  streams its progress. One import at a time **per node**, so nodes import in parallel.
- At the end the node reports row counts, countries and the coverage outline; the core builds the
  region's probes (below) and empties its cache.
- Weekly updates: the core's scheduler updates a region's holders **one at a time**, so one stays
  ready while another re-imports.
- Moving a region: add a holder, then remove the old one.

## Trust score

0–100, for every node. Own nodes start at 100, public nodes at 50 (probation).

| Part | Measured by |
|---|---|
| Availability | Heartbeats and request success over 7 days |
| Speed | p95 latency against a target (e.g. 150 ms) |
| Valid answers | Share passing checks: schema, size, coordinates inside the region's coverage, clean text |
| Probes | Known questions with known answers (below) |
| Agreement | Holders of the same region asked the same probe: OSM ids in both dumps should match in name and position; differences explained by the dump dates are allowed |
| Freshness | Dump date and row counts against the GraphHopper catalog |
| History | How long the node has been around |

**Probes**: when a region is imported, the core can read the same dump once as a stream and keep a few
hundred random places (OSM id, name, coordinates: about 100 KB a region; the dump itself isn't kept).
It then asks holders "search this name" and "reverse at this point" and checks the OSM id that comes
back. On by default for public nodes.

Effects: below 70, a warning and `near` rounded; below 40, suspended automatically (its regions not
served by it) and the admins told; each region size has a minimum score to host it (a node on
probation gets small regions). The dashboard shows each node's score, its parts and history.

## Public nodes

1. The operator runs the image with `GEOPOL_ROLE=node`, `CORE_URL`, a name, a contact, and an invite
   code if the core requires one (it carries the core's certificate fingerprint).
2. The node connects; the core shows it as **pending** with its capacity and the regions it offers.
3. An admin approves it, picks its regions and whether it's `own` or `public`; or refuses it.
4. Revoking a node is immediate; its regions fall back to their other holders.

Registration is open or by invite code only (a setting), and rate limited. The API docs and
`/v1/status` say that community nodes may answer.

## Data model (core)

- `nodes`: id, name, certificate fingerprint, kind (`local`, `own`, `public`), status (`pending`,
  `active`, `suspended`, `revoked`), contact, capacity, last seen, versions.
- `region_holders`: region, node, dump date, imported at, row counts, status (`importing`, `ready`,
  `failed`). Replaces "the region is imported" on `regions`.
- `region_coverage`: a simplified outline per region, for routing.
- `region_probes`: the probe places per region.
- `node_scores`: the daily history of each part of the score.
- `jobs`: gains `node_id`.
- `countries`: merged from what nodes report.
- `federation_invites`: invite codes.

## Steps

Each step ships on its own; steps 1–4 already split regions across your own servers.

1. **Refactor, no behaviour change.** Split `find()` into `exact`, `houses` and `fuzzy`, and
   `reverse()` into its parts; a `Backend` interface with a `LocalBackend`; merging, deduplication and
   the blocklist/private filter in a core layer. A script records answers to reference queries, to
   compare before and after.
2. **Protocol and node role.** `GEOPOL_ROLE`, the WebSocket link (`@hono/node-ws`), ML-KEM-768 + ML-DSA-65
   mutual TLS, `hello` and heartbeats, `RemoteBackend`.
3. **Routing on the core.** `nodes`, `region_holders`, coverage, choosing a holder, fan-out, retry,
   503, "not served" for suspended nodes, `X-GeoPol-Data`.
4. **Imports on nodes.** Jobs per (region, node), progress over the link, one holder updated at a time,
   adding and removing holders.
5. **Registration.** Pending, approve, revoke; invite codes or open registration; the Nodes page.
6. **Trust score.** Answer checks, availability and latency, probes, agreement between holders,
   freshness, automatic suspension, the score in the dashboard.
7. **Docs and status.** Holders per region in `/v1/status`; community nodes in the API docs.
8. **Optional: read replicas inside a node**, for your own nodes only, when one region gets more
   requests than a machine can answer. The node reads `DATABASE_READ_URLS` and spreads its reads over
   the primary and the replicas (imports go to the primary), skips a replica more than N seconds
   behind, and only reports a region ready once every replica has replayed its attach. The core still
   sees one node with one trust score. Unlike holders, replicas copy the node's whole database
   (every region and index, again on every update), so they're for machines side by side.

## Why not inside PostgreSQL

- **Read replicas alone** spread the computing, not the storage: streaming replication copies the
  whole database server, page by page, so every replica holds every region.
- **postgres_fdw** (a region's partition as a table on another server): `geo_norm()` is our own
  function, so it isn't run remotely, and the two-stage ranking would pull many rows over the network;
  the import flow wouldn't fit either.
- **Citus** doesn't fit partitioning by region, and is a lot to run.
