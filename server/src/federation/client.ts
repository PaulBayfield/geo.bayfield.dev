// A node's side of the link: connects to the core (outbound only, so it works behind NAT), checks it's
// the core it was told to trust (the pinned fingerprint), says hello, then answers its queries.
// Reconnects on its own when the connection drops, waiting longer each time.

import { isIP } from "node:net";
import tls from "node:tls";
import { APP_VERSION, nodeConfig } from "../config.ts";
import * as queries from "../node/queries.ts";
import { holdings } from "../node/holdings.ts";
import { sampleRegion } from "../node/sample.ts";
import { cancelImport, configure, recentJobs, removeHeld, reportTo, startImport } from "../node/imports.ts";
import { Link } from "./link.ts";
import { fingerprint, ownIdentity, pem } from "./pki.ts";
import { PQ_TLS, PROTOCOL, type Operation, type Operations, type Welcome } from "./protocol.ts";

/** The longest request the core sends (a query is a few kilobytes). */
const MAX_REQUEST = 1024 * 1024;

const answer = (op: Operation, body: never): Promise<unknown> => {
  switch (op) {
    case "exact":
      return queries.exact(body);
    case "houses":
      return queries.houses(body);
    case "fuzzy":
      return queries.fuzzy(body);
    case "reverse":
      return queries.reverse(body);
    case "status":
      return holdings();
    // Only an active node is sent these (the core checks); the node can't tell from here, and doesn't
    // need to: the link is the core it pinned.
    case "import":
      return Promise.resolve().then(() => startImport(body));
    case "cancel":
      return Promise.resolve(cancelImport((body as Operations["cancel"][0]).id));
    case "remove":
      return removeHeld((body as Operations["remove"][0]).region);
    case "sample": {
      const b = body as Operations["sample"][0];
      return sampleRegion(String(b.region), Number(b.n));
    }
    case "configure": {
      const b = body as Operations["configure"][0];
      return configure(b.region, b.autoUpdate);
    }
    default:
      return Promise.reject(new Error(`Unknown operation ${String(op)}`));
  }
};

type End = "lost" | "unreachable" | "wrong core" | "refused";

export async function startClient() {
  const cfg = nodeConfig!;
  const me = await ownIdentity(`GeoPol node ${cfg.name}`);
  console.log(`GeoPol node "${cfg.name}", fingerprint ${me.fingerprint}`);
  console.log(`  core: ${cfg.host}:${cfg.port}, pinned to ${cfg.fingerprint}`);

  let status = "";
  const session = () =>
    new Promise<End>((resolve) => {
      let end: End = "unreachable";
      const socket = tls.connect({
        host: cfg.host,
        port: cfg.port,
        servername: isIP(cfg.host) ? undefined : cfg.host,
        ...PQ_TLS,
        key: me.key,
        cert: pem(me.certificate),
        // Nobody signs the core's certificate: it's pinned, checked below before anything is sent.
        rejectUnauthorized: false,
      });
      socket.once("close", () => {
        reportTo(null);
        resolve(end);
      });
      socket.once("error", (e) => {
        if (end === "unreachable") console.warn(`Can't reach the core: ${e.message}`);
      });
      socket.once("secureConnect", () => {
        const peer = socket.getPeerX509Certificate();
        if (!peer || fingerprint(Buffer.from(peer.raw)) !== cfg.fingerprint) {
          end = "wrong core";
          console.error(`The server at ${cfg.host}:${cfg.port} isn't the core this node trusts (its fingerprint differs from CORE_FINGERPRINT)`);
          socket.destroy();
          return;
        }
        end = "lost";
        const link = new Link(socket, MAX_REQUEST);
        link.onRequest = (op, body) => answer(op as Operation, body as never);
        link.onMessage = (m) => {
          if (m.t === "ping") link.send({ t: "pong" });
          else if (m.t === "welcome" || m.t === "refused") {
            const w = m as Welcome;
            if (w.t === "refused") {
              end = "refused";
              console.error(`The core refused this node: ${w.reason}`);
            } else if (w.status !== status) {
              status = w.status;
              console.log(
                {
                  pending: `Connected to the core, waiting for an admin to approve this node (${me.fingerprint})`,
                  active: "Connected to the core: answering its queries",
                  suspended: "Connected to the core, but suspended: it sends no queries",
                }[w.status],
              );
            }
          }
        };
        void holdings().then(
          (h) => {
            link.send({ t: "hello", protocol: PROTOCOL, version: APP_VERSION, name: cfg.name, contact: cfg.contact, ...h, jobs: recentJobs(), invite: cfg.invite || undefined });
            reportTo((r) => link.send({ t: "job", ...r }));
          },
          (e) => {
            console.error("Can't read this node's regions:", e);
            link.close();
          },
        );
      });
    });

  void (async () => {
    let wait = 1_000;
    for (;;) {
      const end = await session();
      if (end === "lost") {
        console.warn("Lost the connection to the core; reconnecting");
        status = "";
        wait = 1_000;
      }
      // Refused, or not the right core: no point insisting every second.
      const delay = end === "refused" || end === "wrong core" ? 10 * 60_000 : wait;
      // At most 10 s: while a node is away, queries needing it get 503s (a core restart, a deployment).
      wait = Math.min(wait * 2, 10_000);
      await new Promise((r) => setTimeout(r, delay * (0.8 + Math.random() * 0.4)));
    }
  })();
}
