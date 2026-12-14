# Distributed GeoPol: a core and nodes

**Status:** all 8 steps are done (see Steps): regions spread across your own servers and other
people's, installed from the dashboard; nodes join with invite codes and earn a trust score; the API
docs and README say so; any server can spread its reads over read replicas.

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

## Running a node (today)

1. On the core, set `FEDERATION_PORT=8841` and open that port (TCP, TLS passed through). Nodes reach it
   at the public URL's host on that port, or at `FEDERATION_ADDRESS` if that's set.
2. On the core's Nodes page, make an invite code: "One of my servers" (the node is active as soon as
   it connects) or "Someone else's server" (it waits for approval). The code is shown once.
3. On the node's server: PostGIS and the image with `GEOPOL_ROLE=node`, `DATABASE_URL`, `NODE_NAME`,
   `NODE_CONTACT` and `NODE_INVITE=<the code>`. The code holds the core's address and fingerprint
   (`CORE_ADDRESS` and `CORE_FINGERPRINT` still work, and win). Once known, the node doesn't need the
   code any more.
4. Install its regions from the dashboard (Regions → a region → Install on), or with
   `npm run import` on the node itself.
5. From then on the core asks it about its regions. If it stops answering, its regions go to another
   holder, or queries needing them get a 503 until it's back. Regions imported on it later are picked
   up within a minute.

## Link between nodes and the core

The node connects to the core (outbound), so it can sit behind NAT and opens no port.

- **Transport**: TLS 1.3 on a dedicated core port (`FEDERATION_PORT`, e.g. 8841), reached directly or
  through a proxy passing TLS through untouched (one that terminates TLS would replace the algorithms
  below). One JSON message per line; no WebSocket, it would add nothing over TLS here.
  - Key exchange: **ML-KEM-768 only** (`ecdhCurve: "MLKEM768"`).
  - Signatures: **ML-DSA-65 only** (`sigalgs: "mldsa65"`), on both certificates.
  - Core identity: an ML-DSA-65 key pair and a self-signed certificate (`federation/pki.ts` writes the
    X.509 itself: Node can sign with ML-DSA but not make certificates), kept in the `identity` table.
    Nodes pin its SHA-384 fingerprint (`CORE_FINGERPRINT`; later, in the invite code) and refuse
    anything else.
  - Node identity: the same, made on first start, presented as a client certificate (mutual TLS); the
    core knows a node by its certificate's fingerprint.
  - Checked: Node 24.14 / OpenSSL 3.5 here and the production image (Node 24.24, OpenSSL 3.5.10);
    `openssl s_client` reports `Negotiated TLS1.3 group: MLKEM768`, `Peer signature type: mldsa65`;
    a client offering only X25519, or accepting only ECDSA/RSA signatures, fails the handshake. Both
    roles refuse to start without ML-DSA support.
- **Messages** (`federation/protocol.ts`): request/response with ids, many in flight on one connection.
  - node → core: `hello` first (protocol and app version, name, contact; CPUs, memory, database size;
    regions held with dump date, row counts and countries; country names).
  - core → node: `welcome` (pending, active or suspended) or `refused`; `req` for `exact`, `houses`,
    `fuzzy`, `reverse`, `status` (later `import`, `cancel`, `remove`); `ping` every 10 s, answered
    `pong`. Either side hearing nothing for 35 s drops the connection; the node reconnects, waiting
    longer each time (1 s to 10 s, so a core restart costs seconds of 503s, not minutes; 10 min after
    a refusal or a wrong fingerprint).
  - A query carries everything it needs (the words already turned into tsqueries with their synonyms,
    the layers, the ranking weights), so nodes keep no settings: nothing to sync.
- Incompatible protocol versions are refused at `hello`.

Still classical, outside this plan: the public HTTPS certificate (public CAs don't issue ML-DSA
certificates yet; the key exchange can be post-quantum if the proxy allows it) and Authentik's tokens
(RS256). SHA-256 for API key hashes stays: hashes aren't meaningfully weakened by quantum computers.

## Answering a request

1. Access checks and the response cache, unchanged.
2. **Routing** (`routing.ts`). Every holder reports, with each region, its countries and coverage
   boxes (its states' extents, else its country's). `countries=` and `bbox=` keep the regions that
   match; a reverse point keeps those whose boxes, widened by 0.1° and the radius, hold it; otherwise
   every region. Custom places are always included (they can be anywhere). For each region, one holder:
   1. eligible: active and connected (later: trust score above the threshold);
   2. the newest dump; holders more than `maxAgeDays` older (Settings → nodes, 14 by default) only as a
      fallback;
   3. then the fastest (a moving average of its answer times; this server counts as 0), or in turns
      (`spread`).
   - The holders are chosen once per request, so every step of it asks the same servers.
   - A holder failing or timing out (`NODE_TIMEOUT_MS`): its regions go to the next holder, once, and
     it's asked last for 30 s; after 3 failures in a row it isn't asked at all for those 30 s, so
     requests stop waiting for it to time out.
   - A needed region with no holder left: **503** with `Retry-After: 30`, the regions named in the
     body. A node that disconnects is known at once (its connection closes), without waiting.
   - Each holder is asked only about its regions (`region IN (…)`, separate parameters, so PostgreSQL
     skips the other partitions even with a generic plan): a server holding a region the core asked of
     another server leaves it out.
3. `exact` on the chosen holders, in parallel; the results merged by score and deduplicated.
   Scores are per row (importance, name match, prefix bonus, distance), and ties are broken by OSM id
   everywhere, so merging them gives the order a single server would. Only the long tail's limits
   (3,000 candidates, 300 ms of typo search) apply per server: split, a query sees more candidates.
4. A house number in the query: `houses` only on the holders of the top five streets.
5. Fewer than three results: `fuzzy` (decided on the merged results, as before).
6. Blocklist, private places, formatting, cache: on the core.
7. **Reverse**: the closest address and the closest street across holders; areas merged and sorted by
   layer, then by area (holders return `ST_Area`). Routing by point usually means one holder.

Responses say which data answered: `X-GeoPol-Data: europe-belgium=2026-12-06, europe-malta=2026-12-06`
(the regions in the answer, with the dump of the holder that answered; exposed to browsers by CORS).
`/v1/status` lists every region served, with its freshest dump, how many servers hold it, and
`community: true` when one of them is someone else's.

## Imports

- Installing a region: the Regions page asks which server (this one, or any active node; suggested:
  a connected server that doesn't hold it yet, the one with the smallest database). Updates, removals
  and the automatic-update switch apply to one holder: the list has a row per region and server.
- The core queues the job (`jobs.node_id`) and sends it to the node (`import`); the node runs the
  existing import (download, COPY, indexes, swap) on its own database and reports its progress every
  2 s (`job` messages), then how it ended. Cancelling sends `cancel`; removing sends `remove`.
- One import at a time **per server**, servers in parallel; a region is imported on **one server at a
  time**, so while one holder updates, the others keep answering (an update only swaps its tables in
  at the very end anyway).
- A job is marked done once the core has read what the node holds now: done means it answers.
- A node that disconnects keeps importing; its hello, when it's back, carries its latest jobs, and the
  core settles them (a job the node doesn't know: "Interrupted: the node restarted"). A core restart
  doesn't stop a node's import either. Half-filled tables left by an interrupted import are dropped
  when the server starts (unless another process is still filling them).
- Automatic updates: the scheduler checks this server's regions and each active node's (each reports
  its regions' languages, house numbers and automatic-update switch), and queues one job per holder.
- Moving a region: install it on the new server, then remove it from the old one.

## Trust score

0–100, for every node (`trust/`), computed every 10 minutes from the last 7 days. A part with too
little measured (under an hour connected, 50 answers or 16 probes) counts as the node's starting
point: 100 for your own nodes, 50 for community ones (probation).

| Part | Weight | Measured by |
|---|---|---|
| Availability | 30 | Connected while active (checked every 10 s), and answers that didn't fail or time out: the worse of the two; 100 from 99%, 0 at 80% |
| Speed | 15 | 95th percentile of its answer times: 100 up to 150 ms, 0 from 2 s |
| Valid answers | 20 | Answers passing the checks: places inside the region they say (its boxes, padded 0.5°) and one that was asked about, valid coordinates and OSM ids, clean text, no more places than asked for. Each 1% failing costs 10 points; a failing answer is also thrown away, and the query goes to another holder |
| Probes | 20 | Known places asked about (below): 100 from 90% right, 0 at 50% |
| Freshness | 10 | Its regions' dumps against the catalog's newest: 100 within 14 days, 0 at 90 |
| History | 5 | Time since it was approved: 100 after 30 days |

A serious fault isn't averaged away: the score is at most the worst of availability, valid answers
and probes, plus 35. A node down half the time, or passing under half its probes, ends below 40.

**Probes**: up to 200 per region, half addresses, half points halfway along streets (not vertices:
a vertex is often a junction, where another street is just as near). They come from a copy we trust:
this server's database, else one of your own nodes' (`sample`), else, for a region only community
nodes hold, the dump itself, read once as a stream and not kept (Malta: 5 s). Picked again after
30 days. Every 15 minutes each active node is asked about 8 probes of one of its regions, in turns:
"what's within 30 m of this point" (a reverse), passed if the place is there (same OSM id, or the
same house number or street name within 2 m). Checked: against a correct copy, 799 of 800 probes
pass; against one 100 m off, 3 of 200.

Effects, on community nodes: below 70, `near` is rounded to 0.1° (about 10 km) in what it's sent;
a region over 100,000 places needs 50, over a million 70 (bigger ones aren't served from it, and
the Nodes page says so); below 40, once 6 hours have been measured, it's suspended, with the reason
on the Nodes page (an admin resuming it clears it). Your own nodes are only warned (in the log, and a
yellow score on the page): suspending your own server for being down would keep it out once fixed.
The Nodes page shows each node's score, its parts, and its last 30 days.

## Public nodes

1. The operator runs the image with `GEOPOL_ROLE=node`, a name, a contact and the invite code the
   core's admin gave them (`NODE_INVITE`). With registration open, `CORE_ADDRESS` and
   `CORE_FINGERPRINT` instead, no code needed.
2. The node connects; the core shows it as **pending** (Nodes page) with its capacity and the regions
   it offers. Nothing is asked of it yet.
3. An admin approves it (as a community node, or as their own) or refuses it (revoked). Its regions
   are served unless the admin turns some off (click a region on its card).
4. Suspending stops asking it, at once; revoking also disconnects it and keeps its key out for good;
   forgetting removes it (it comes back as a new node). Its regions fall back to their other holders.

Registration (Nodes page): with an invite code only (the default), open (anyone, pending until
approved), or closed (no new node, even with a code; known ones still connect). A code works once and
expires (1 to 90 days); the core keeps only the SHA-256 of its secret. New nodes are limited to 10 an
hour per address, and 20 waiting for approval. `/v1/status` says `communityNodes: true` while a
community node is active and connected; the API docs will say so too (step 7).

## Data model (core)

- `identity` (every server): its ML-DSA-65 key and certificate. *Done.*
- `nodes`: id, name, certificate and its fingerprint, kind (`own`, `public`), status (`pending`,
  `active`, `suspended`, `revoked`), contact, version, capacity and regions (as last reported),
  address, approval, last seen. *Done.*
- Holders: in memory (`routing.ts`), from this server's `regions` and each active node's last report
  (`nodes.regions`), with each region's countries and coverage boxes. *Done.* A `region_holders` table
  may come with step 4, for imports in progress.
- `region_probes`: the probe places per region; `node_stats`: what's measured per node and day, with the
  day's score; `nodes.score`, `score_parts`, `status_reason`. *Done.*
- `jobs`: gains `node_id`. *Done.*
- `countries`: merged from what nodes report.
- `node_invites`: invite codes (the hash of their secret); `nodes.disabled_regions`, `nodes.invite_id`. *Done.*

## Steps

Each step ships on its own; steps 1–4 already split regions across your own servers.

1. **Refactor, no behaviour change.** *Done.* The SQL a node runs is in `node/queries.ts` and takes
   everything a query needs; `geocode.ts` decides each step on every backend's answers together,
   merges and filters them; `backend.ts` lists the backends. `npm run reference` records the answers
   to 215 reference queries and compares two recordings: identical before and after.
2. **Protocol and node role.** *Done.* `GEOPOL_ROLE` (`roles/core.ts`, `roles/node.ts`); the link
   (`federation/`): ML-KEM-768 + ML-DSA-65 mutual TLS with pinned fingerprints, `hello`, `welcome`,
   pings, reconnection; the core's `nodes` table (new nodes pending), the remote backend (a node that
   doesn't answer within `NODE_TIMEOUT_MS`: 503 with `Retry-After`), and `/api/app/nodes` to list,
   approve, suspend, revoke or forget nodes (no page yet: step 5). Ties are broken by OSM id
   everywhere, so equal scores come out in the same order whichever server holds the places.
   Checked with a core holding Belgium and a node holding Malta and Andorra, against one database
   holding all three: 212 of the 215 reference answers identical, scores included; the 3 others are
   better, because the long tail's limits (3,000 candidates, 300 ms of typo search) now apply per
   server.
3. **Routing on the core.** *Done.* `routing.ts`: holders (this server and each active node, with what
   it last reported; nodes are asked again every minute, this server re-reads its own after imports
   and every minute), coverage boxes, choosing a holder per region, retry, giving up on a failing
   holder for 30 s, 503 only for the regions a request needs, `X-GeoPol-Data`, `/v1/status` from the
   holders. Holders live in memory, rebuilt from `regions` and `nodes.regions`, rather than in a
   `region_holders` table (step 4 may add one, for imports in progress). Checked: the core alone
   answers the 215 reference queries exactly as step 2 did; core + node exactly as step 2's split did;
   with the node down, `countries=be`, a box around Brussels and reverse in Brussels still answer
   while anything needing Malta or Andorra gets a 503 naming them; Malta on both servers, the core's
   copy 30 days older: the node's answers, and when the node's database freezes, the first request
   waits for the timeout (2 s) and is answered by the core's copy, the next ones at once (48 ms);
   30 s after the node recovers it's asked again.
4. **Imports on nodes.** *Done.* Protocol 3: `import`, `cancel`, `remove`, `configure` requests and
   `job` reports; the queue per server (`import/jobs.ts`), the Regions page's server column and picker,
   the server in the activity panel. Checked with a core and a node: four imports queued at once ran
   two at a time (one per server), and the two of Andorra (one per server) one after the other; a
   region was served the moment its job showed done; cancelling on the node dropped its tables; a
   node restarted mid-import ended its job as interrupted (and dropped the tables at start); a core
   restarted mid-import picked the job up again and saw it finish.
5. **Registration.** *Done.* Invite codes (`node_invites`, `NODE_INVITE`), registration open, by
   invite or closed, a limit per address, the Nodes page (approve, suspend, resume, revoke, forget,
   regions served per node, the routing settings), `communityNodes` in `/v1/status`. Protocol 4.
   Checked with a second, empty node: refused without a code; with a community code, pending, and the
   same code refused once used; with an own code, active at once; `communityNodes` true for a
   connected community node, false once suspended; closed registration refusing even a valid code;
   open registration taking a node without one; a region turned off on a node leaving `/v1/status`.
   The page itself was type-checked and built, not seen in a browser.
6. **Trust score.** *Done.* `trust/`: counts per node and day (`node_stats`), answer checks, probes
   (`region_probes`, the `sample` operation, protocol 5), the score and its effects, the Nodes page's
   score, parts and history. Checked: the checks against crafted bad answers (outside the region, a
   region not asked, bad coordinates or ids, control characters, too many); probes against a correct
   and a shifted copy; each probe source; scores for healthy, slow, flaky and dishonest nodes; live, a
   round of 8 probes passed and the score computed; a node made community saw `near` rounded; with
   a day of 25% uptime it was suspended, its region no longer served, the reason shown.
7. **Docs and status.** *Done.* `/v1/status` gives each region's holders and `community`. The
   dashboard's API docs gain "Where answers come from": `X-GeoPol-Data`, the 503, and what community
   nodes receive (what's searched and the region; never the key or IP; `near` rounded until trusted;
   a reverse's point as it is). The README covers spreading across servers, the 503, the header, the
   new variables and folders. Checked: `community` follows a node switched between own and community.
8. **Read replicas** (optional), *Done*, for when one server gets more queries than its database can
   answer. Any server (a node, or the core for the regions it holds) reads `DATABASE_READ_URLS`:
   PostgreSQL streaming replicas of its database. Geocoding reads take turns between the primary and
   the replicas; imports, settings, the dashboard and the trust score stay on the primary. The core
   still sees one node with one trust score. Unlike holders, replicas copy the whole database (every
   region and index, again on every update), so they're for machines side by side. (`replicas.ts`)
   - **A region is read from a replica only once it has it.** When the server first sees a region's
     import (its holdings), or edits custom places, it notes the primary's WAL position; a replica
     answers for that region once it has replayed past it. No waiting before a region is ready: its
     queries go to the primary meanwhile.
   - **Lag**: every 2 s, how far each replica has replayed, against the primary's position over the
     last minutes: its lag is the age of the oldest write it hasn't replayed (0 when it has them all,
     even when nothing is written). Over `REPLICA_MAX_LAG_S` (30), it gets nothing until it catches up.
   - **Failures**: a replica that's unreachable, or replicating another database (its system
     identifier), gets nothing; a query that fails on one is asked of the primary.
   - `/api/health` lists each replica's state and lag (no host names; the log has them).
   - Checked with a streaming replica of the test node's database: searches split between the two;
     with replay paused, a region imported meanwhile was never read from it while the others still
     were, and it was again once replay resumed; paused with a write, it was set aside past 10 s and
     back on resuming; stopped, then killed under traffic: every query still answered.

## Why not inside PostgreSQL

- **Read replicas alone** spread the computing, not the storage: streaming replication copies the
  whole database server, page by page, so every replica holds every region.
- **postgres_fdw** (a region's partition as a table on another server): `geo_norm()` is our own
  function, so it isn't run remotely, and the two-stage ranking would pull many rows over the network;
  the import flow wouldn't fit either.
- **Citus** doesn't fit partitioning by region, and is a lot to run.
