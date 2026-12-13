// GeoPol: the core (the API, the dashboard, and a node of its own) or a node, as GEOPOL_ROLE says
// (docs/distributed.md).

import { ROLE } from "./config.ts";

await import(ROLE === "node" ? "./roles/node.ts" : "./roles/core.ts");
