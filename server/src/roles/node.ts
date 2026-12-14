// A node: holds regions in its own database and answers the core's queries over the link it opens
// (docs/distributed.md). No dashboard, no sign-in, no public port: only a health check on 127.0.0.1,
// for the container's HEALTHCHECK. Regions are imported with `npm run import` for now.

import { createServer } from "node:http";
import { PORT } from "../config.ts";
import { migrate, sql } from "../db.ts";
import { startClient } from "../federation/client.ts";
import { dropLeftovers } from "../import/run.ts";
import { checkPostQuantum } from "../federation/pki.ts";
import { replicaStatus, startReplicas } from "../replicas.ts";

checkPostQuantum();
await migrate();
void dropLeftovers().catch((e) => console.warn("Can't clean up unfinished imports:", e));
await startReplicas();
await startClient();

createServer((req, res) => {
  if (req.url !== "/api/health") {
    res.writeHead(404).end();
    return;
  }
  sql`SELECT 1`.then(
    () => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: true, replicas: replicaStatus() })),
    () => res.writeHead(503, { "Content-Type": "application/json" }).end('{"ok":false}'),
  );
}).listen(PORT, "127.0.0.1");
