// What the core and its nodes say to each other (docs/distributed.md).
//
// A node opens a TLS 1.3 connection to the core: ML-KEM-768 to agree on keys, ML-DSA-65 certificates
// on both sides (mutual TLS), nothing else accepted. Over it, one JSON message per line:
//
//   node → core   hello      who it is, what it holds (first message, within 10 s)
//   core → node   welcome    its status: pending (not used yet), active, suspended; or refused, then closed
//   core → node   req        a query (exact, houses, fuzzy, reverse), status, or a change to what it
//                            holds (import, cancel, remove, configure); the node answers with res
//   node → core   job        an import's progress (every 2 s), then how it ended
//   core → node   ping       every 10 s; the node answers pong. Either side hearing nothing for 35 s closes.

import type { Progress } from "../import/run.ts";
import type { Probe } from "../node/sample.ts";
import type { ExactQuery, FuzzyQuery, Hit, HousesQuery, ReverseParts, ReverseQuery } from "../node/queries.ts";

/** Changes when a message changes shape: the core refuses a node speaking another version. */
export const PROTOCOL = 5;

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
  /** Disk its tables and indexes take. */
  bytes: number;
  /** How it was imported, for its next update. */
  languages: string[];
  houseNumbers: boolean;
  /** Updated by the core's scheduler (Settings → Data). */
  autoUpdate: boolean;
}

/** An import the core asked a node to run (its id is the core's job id). */
export interface ImportJob {
  id: number;
  region: string;
  name: string;
  path: string;
  url: string;
  languages: string[];
  houseNumbers: boolean;
}

/** How an import is going on a node: sent as it goes, and in the hello (after a reconnection). */
export interface JobReport {
  id: number;
  status: "running" | "done" | "failed" | "cancelled";
  progress: Partial<Progress>;
  error: string | null;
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
  /** The imports it ran since it started (the latest few), so the core learns how they ended. */
  jobs: JobReport[];
  /** An invite code's secret: lets a node the core doesn't know yet in (Settings → registration). */
  invite?: string;
}

export type NodeStatus = "pending" | "active" | "suspended";

export type Welcome = { t: "welcome"; status: NodeStatus; id: string } | { t: "refused"; reason: string };

/** What the core can ask, and what each answer is. */
export interface Operations {
  exact: [ExactQuery, Hit[]];
  houses: [HousesQuery, Hit[]];
  fuzzy: [FuzzyQuery, Hit[]];
  reverse: [ReverseQuery, ReverseParts];
  status: [Record<string, never>, Holdings];
  /** Starts an import (one at a time): answered at once, then reported with job messages. */
  import: [ImportJob, { ok: true }];
  cancel: [{ id: number }, { ok: true }];
  remove: [{ region: string }, Holdings];
  configure: [{ region: string; autoUpdate: boolean }, Holdings];
  /** Places picked at random from a region, to ask other holders about (trust score probes). */
  sample: [{ region: string; n: number }, Probe[]];
}

export type Holdings = Pick<Hello, "capacity" | "regions" | "countries">;

export type Operation = keyof Operations;
export const OPERATIONS: Operation[] = ["exact", "houses", "fuzzy", "reverse", "status", "import", "cancel", "remove", "configure", "sample"];
