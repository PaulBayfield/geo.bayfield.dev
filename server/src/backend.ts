// How the core asks a server for answers: its own database, or a node (federation/server.ts). All go
// through the same interface, so the core merges their answers the same way, whoever holds what.
// Which server is asked about which region is routing.ts's choice.

import * as node from "./node/queries.ts";
import type { ExactQuery, FuzzyQuery, Hit, HousesQuery, ReverseParts, ReverseQuery } from "./node/queries.ts";

export interface Backend {
  exact(q: ExactQuery): Promise<Hit[]>;
  houses(q: HousesQuery): Promise<Hit[]>;
  fuzzy(q: FuzzyQuery): Promise<Hit[]>;
  reverse(q: ReverseQuery): Promise<ReverseParts>;
}

/** A node that didn't answer (not connected, too slow, failing): its regions can go to another holder. */
export class NodeUnavailable extends Error {}

/** This server's own database. */
export const local: Backend = {
  exact: node.exact,
  houses: node.houses,
  fuzzy: node.fuzzy,
  reverse: node.reverse,
};
