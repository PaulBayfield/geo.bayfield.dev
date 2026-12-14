// Invite codes for new nodes (Settings → registration: invite). A code carries what a node needs to
// find and trust the core (its address and fingerprint) and a secret that lets it in once; the core
// keeps only the secret's SHA-256. An invite for one of your own servers lets the node in active; one
// for someone else's leaves it pending, for an admin to approve.

import { createHash, randomBytes } from "node:crypto";
import { FEDERATION_ADDRESS, INVITE_PREFIX } from "../config.ts";
import { sql } from "../db.ts";
import { HttpError } from "../http.ts";

const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");

export interface Invite {
  id: string;
  kind: "own" | "public";
  note: string;
  createdBy: string | null;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  usedBy: string | null;
}

const COLUMNS = sql`id, kind, note, created_by, created_at, expires_at, used_at, used_by`;

/** Invites not used and not expired, and those used or expired in the last 30 days. */
export const listInvites = () =>
  sql<Invite[]>`
    SELECT ${COLUMNS} FROM node_invites
    WHERE (used_at IS NULL AND expires_at > now() - interval '30 days') OR used_at > now() - interval '30 days'
    ORDER BY created_at DESC LIMIT 100`;

/** Makes an invite; the code is returned this once. */
export async function createInvite(opts: { kind: "own" | "public"; note: string; days: number; fingerprint: string | null }, by: string) {
  if (!FEDERATION_ADDRESS || !opts.fingerprint) throw new HttpError(409, "Nodes aren't enabled on this server (FEDERATION_PORT)");
  const secret = randomBytes(24).toString("base64url");
  const [invite] = await sql<Invite[]>`
    INSERT INTO node_invites (id, secret_hash, kind, note, created_by, expires_at)
    VALUES (${`i_${randomBytes(5).toString("hex")}`}, ${hash(secret)}, ${opts.kind}, ${opts.note}, ${by}, now() + make_interval(days => ${opts.days}))
    RETURNING ${COLUMNS}`;
  const code = INVITE_PREFIX + Buffer.from(JSON.stringify({ a: FEDERATION_ADDRESS, f: opts.fingerprint, s: secret })).toString("base64url");
  return { ...invite, code };
}

export async function deleteInvite(id: string) {
  await sql`DELETE FROM node_invites WHERE id = ${id} AND used_at IS NULL`;
}

/** Uses an invite (once): its kind and who made it, or null if it's unknown, used or expired. */
export async function useInvite(secret: string): Promise<{ id: string; kind: "own" | "public"; createdBy: string | null } | null> {
  if (!secret) return null;
  const [row] = await sql<{ id: string; kind: "own" | "public"; createdBy: string | null }[]>`
    UPDATE node_invites SET used_at = now()
    WHERE secret_hash = ${hash(secret)} AND used_at IS NULL AND expires_at > now()
    RETURNING id, kind, created_by`;
  return row ?? null;
}
