// What the core and its nodes say to each other (docs/distributed.md).
//
// A node opens a TLS 1.3 connection to the core: ML-KEM-768 to agree on keys, ML-DSA-65 certificates
// on both sides (mutual TLS), nothing else accepted. Over it, one JSON message per line:
//
//   node → core   hello      who it is, what it holds (first message, within 10 s)
//   core → node   welcome    its status: pending (not used yet), active, suspended; or refused, then closed
//   core → node   req        a query (exact, houses, fuzzy, reverse) or status; the node answers with res
//   core → node   ping       every 10 s; the node answers pong. Either side hearing nothing for 35 s closes.

import type { ExactQuery, FuzzyQuery, Hit, HousesQuery, ReverseParts, ReverseQuery } from "../node/queries.ts";

/** Changes when a message changes shape: the core refuses a node speaking another version. */
export const PROTOCOL = 2;

/** TLS options both sides use: post-quantum key agreement and signatures only. */
export const PQ_TLS = {
  minVersion: "TLSv1.3",
  maxVersion: "TLSv1.3",
  ecdhCurve: "MLKEM768",
  sigalgs: "mldsa65",
} as const;

export const PING_MS = 10_000;
/** Nothing heard for this long: the connection is dead. */
export const SILENCE_MS = 35_000;
/** The core waits this long for a hello. */
export const HELLO_MS = 10_000;

/** A region as a node holds it. */
export interface HeldRegion {
  id: string;
  name: string;
  dumpDate: string | null;
  importedAt: string | null;
  features: number;
  addresses: number;
  /** ISO codes, lowercase. */
  countries: string[];
  /**
   * Where its places are, roughly: [west, south, east, north] boxes (its states', else its country's),
   * for the core to route bounding boxes and points. West > east crosses the antimeridian.
   */
  boxes: [number, number, number, number][];
}

export interface Hello {
  t: "hello";
  protocol: number;
  version: string;
  name: string;
  contact: string;
  capacity: { cpus: number; memoryBytes: number; databaseBytes: number };
  regions: HeldRegion[];
  /** The names of the countries in those regions, in every language (labels). */
  countries: { code: string; names: Record<string, string> }[];
}

export type NodeStatus = "pending" | "active" | "suspended";

export type Welcome = { t: "welcome"; status: NodeStatus; id: string } | { t: "refused"; reason: string };

/** What the core can ask, and what each answer is. */
export interface Operations {
  exact: [ExactQuery, Hit[]];
  houses: [HousesQuery, Hit[]];
  fuzzy: [FuzzyQuery, Hit[]];
  reverse: [ReverseQuery, ReverseParts];
  status: [Record<string, never>, Pick<Hello, "capacity" | "regions" | "countries">];
}

export type Operation = keyof Operations;
export const OPERATIONS: Operation[] = ["exact", "houses", "fuzzy", "reverse", "status"];
