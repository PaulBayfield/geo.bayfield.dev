// Where the core sends a query: the nodes holding the regions it needs (docs/distributed.md).
//
// The core's own database is one; each active node is another (federation/server.ts). All go through
// the same interface, so the core merges their answers the same way, whoever holds what.

import * as node from "./node/queries.ts";
import type { ExactQuery, FuzzyQuery, Hit, HousesQuery, ReverseParts, ReverseQuery } from "./node/queries.ts";

export interface Backend {
  /** "local", or a node's id. */
  readonly id: string;
  exact(q: ExactQuery): Promise<Hit[]>;
  houses(q: HousesQuery): Promise<Hit[]>;
  fuzzy(q: FuzzyQuery): Promise<Hit[]>;
  reverse(q: ReverseQuery): Promise<ReverseParts>;
}

/** This server's own database. */
export const local: Backend = {
  id: "local",
  exact: node.exact,
  houses: node.houses,
  fuzzy: node.fuzzy,
  reverse: node.reverse,
};

/** The active nodes (federation/server.ts sets this when the core accepts nodes). */
let remotes: () => Backend[] = () => [];

export function setRemotes(list: () => Backend[]) {
  remotes = list;
}

/** The backends a query goes to: this server's database, and every active node. */
export function backends(): Backend[] {
  return [local, ...remotes()];
}
