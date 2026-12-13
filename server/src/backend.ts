// Where the core sends a query: the nodes holding the regions it needs (docs/distributed.md).
//
// For now there is one, the local database, which holds every region; it goes through the same
// interface the remote nodes will, so the core's merging is already what it will be with several.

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

/** The backends a query goes to. */
export function backends(): Backend[] {
  return [local];
}
