// Server configuration, read once from the environment (see server/.env.example).
// Everything about the geocoding itself (regions, API keys, limits, ranking…) is set live in the
// dashboard and kept in the database (see settings.ts): this is only what the server needs to start.

import { availableParallelism, hostname } from "node:os";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing environment variable ${name} (see server/.env.example)`);
  return value;
}

const flag = (name: string, fallback: boolean) => {
  const v = process.env[name]?.trim().toLowerCase();
  return v ? v === "true" || v === "1" || v === "yes" : fallback;
};

const list = (name: string) =>
  (process.env[name] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * What this server is (docs/distributed.md): the core (the API, the dashboard, and a node of its own)
 * or a node (holds regions and answers the core's queries; no dashboard, no public port).
 */
export const ROLE = (() => {
  const v = (process.env.GEOPOL_ROLE ?? "core").trim().toLowerCase();
  if (v !== "core" && v !== "node") throw new Error("GEOPOL_ROLE is core or node");
  return v;
})();

export const PUBLIC_URL = (ROLE === "core" ? required("PUBLIC_URL") : (process.env.PUBLIC_URL ?? "http://localhost")).replace(/\/+$/, "");
export const PORT = Number(process.env.PORT ?? 8840);
export const DATABASE_URL = required("DATABASE_URL");
export const DIST_DIR = resolve(process.env.DIST_DIR ?? resolve(import.meta.dirname, "../../dist"));
export const SECURE_COOKIES = PUBLIC_URL.startsWith("https://");

/** Set by the Docker build; when running from a checkout, the root package.json's version. */
export const APP_VERSION = (() => {
  const env = process.env.APP_VERSION?.trim();
  if (env && env !== "dev") return env;
  try {
    return (JSON.parse(readFileSync(resolve(import.meta.dirname, "../../package.json"), "utf8")) as { version?: string }).version ?? "dev";
  } catch {
    return "dev";
  }
})();

/** Look on GitHub for a newer release (shown in Settings → About). */
export const UPDATE_CHECK = flag("UPDATE_CHECK", true);

/**
 * Local development only: signs straight in as this user, without the identity provider.
 * Ignored unless PUBLIC_URL is localhost, so it can't be switched on in production by mistake.
 */
export const DEV_LOGIN_USER = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(PUBLIC_URL) ? process.env.DEV_LOGIN_USER?.trim() || null : null;

if (ROLE === "core" && !process.env.OIDC_ISSUER && !DEV_LOGIN_USER) {
  throw new Error("Set OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET: the GeoPol dashboard signs in through your identity provider (see server/.env.example)");
}

/** Sign in with Authentik (or any OIDC provider): the only way into the dashboard. */
export const oidc =
  ROLE === "core" && process.env.OIDC_ISSUER
  ? {
      issuer: process.env.OIDC_ISSUER.trim()
        .replace(/^["']|["']$/g, "")
        .replace(/\/+$/, ""),
      clientId: required("OIDC_CLIENT_ID"),
      clientSecret: required("OIDC_CLIENT_SECRET"),
      name: process.env.OIDC_NAME ?? "Authentik",
      redirectUri: `${PUBLIC_URL}/api/auth/oidc/callback`,
      autoCreate: flag("OIDC_AUTO_CREATE", true),
      allowedGroups: list("OIDC_ALLOWED_GROUPS"),
      adminGroups: list("OIDC_ADMIN_GROUPS"),
    }
  : null;

/** Header your reverse proxy puts the visitor IP in (e.g. cf-connecting-ip). Unset: the TCP peer. */
export const CLIENT_IP_HEADER = process.env.CLIENT_IP_HEADER?.toLowerCase();

const days = (name: string, fallback: number) => {
  const v = Number(process.env[name] || fallback);
  if (!Number.isFinite(v) || v <= 0) throw new Error(`${name} must be a number of days (see server/.env.example)`);
  return v;
};
/** A device that hasn't picked its own duration stays signed in this long without activity. */
export const SESSION_IDLE_DAYS = days("SESSION_IDLE_DAYS", 30);
/** However active, a session ends this long after its sign-in. */
export const SESSION_MAX_DAYS = days("SESSION_MAX_DAYS", 90);

/** Where the Photon dumps come from (GraphHopper publishes them, per continent and country). */
export const DUMP_BASE_URL = (process.env.DUMP_BASE_URL ?? "https://download1.graphhopper.com/public").trim().replace(/\/+$/, "");

/** Threads parsing a dump during an import (it's the slow part). Default: the cores minus one, at most 8. */
export const IMPORT_WORKERS = Math.max(1, Number(process.env.IMPORT_WORKERS ?? Math.min(8, availableParallelism() - 1)));

/** An http(s) URL from the environment, or null when unset; anything else stops the server. */
function httpUrl(name: string): URL | null {
  const v = process.env[name]?.trim();
  if (!v) return null;
  try {
    const url = new URL(v);
    if (url.protocol === "https:" || url.protocol === "http:") return url;
  } catch {
    // Reported below.
  }
  throw new Error(`${name} should be an http(s) URL`);
}

/** Umami analytics on the dashboard pages (not the API), when UMAMI_WEBSITE_ID and UMAMI_SCRIPT_URL are set. */
export const umami = (() => {
  const websiteId = process.env.UMAMI_WEBSITE_ID?.trim();
  const scriptUrl = httpUrl("UMAMI_SCRIPT_URL");
  if (!websiteId && !scriptUrl) return null;
  if (!websiteId || !scriptUrl) throw new Error("Umami needs both UMAMI_WEBSITE_ID and UMAMI_SCRIPT_URL");
  if (!/^[\w-]{1,64}$/.test(websiteId)) throw new Error("UMAMI_WEBSITE_ID should be the website's id from Umami (a UUID)");
  return {
    websiteId,
    scriptUrl: scriptUrl.href,
    hostUrl: httpUrl("UMAMI_HOST_URL")?.href.replace(/\/+$/, "") ?? null,
    domains: list("UMAMI_DOMAINS"),
  };
})();

// ---------- Nodes (docs/distributed.md) ----------

/**
 * The core: the port nodes connect to (TLS 1.3, ML-KEM-768 and ML-DSA-65 only). Unset: no nodes, the
 * core answers from its own database alone.
 */
export const FEDERATION_PORT = (() => {
  const v = process.env.FEDERATION_PORT?.trim();
  if (ROLE !== "core" || !v) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error("FEDERATION_PORT should be a port number");
  return n;
})();

/** The core: how long it waits for a node's answer before giving up (503). */
export const NODE_TIMEOUT_MS = Math.max(100, Number(process.env.NODE_TIMEOUT_MS || 2000));

/**
 * The core: the address nodes reach it at (host:port), written into invite codes. Default: the public
 * URL's host and FEDERATION_PORT.
 */
export const FEDERATION_ADDRESS =
  process.env.FEDERATION_ADDRESS?.trim() || (FEDERATION_PORT && PUBLIC_URL ? `${new URL(PUBLIC_URL).hostname}:${FEDERATION_PORT}` : null);

/** An invite code: "geopol-invite-" and base64url JSON of the core's address, fingerprint and a secret. */
export const INVITE_PREFIX = "geopol-invite-";

export function decodeInvite(code: string): { address: string; fingerprint: string; secret: string } | null {
  if (!code.startsWith(INVITE_PREFIX)) return null;
  try {
    const v = JSON.parse(Buffer.from(code.slice(INVITE_PREFIX.length), "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof v.a !== "string" || typeof v.f !== "string" || typeof v.s !== "string") return null;
    return { address: v.a, fingerprint: v.f, secret: v.s };
  } catch {
    return null;
  }
}

/**
 * A node: the core it connects to, pinned by its certificate's fingerprint, and how it introduces itself.
 * NODE_INVITE (an invite code from the core's Nodes page) gives the address and fingerprint, and lets a
 * new node in; CORE_ADDRESS and CORE_FINGERPRINT, if set, win.
 */
export const nodeConfig =
  ROLE === "node"
    ? (() => {
        const inviteCode = process.env.NODE_INVITE?.trim() ?? "";
        const invite = inviteCode ? decodeInvite(inviteCode) : null;
        if (inviteCode && !invite) throw new Error(`NODE_INVITE isn't an invite code (they start with ${INVITE_PREFIX})`);
        const address = process.env.CORE_ADDRESS?.trim() || invite?.address || required("CORE_ADDRESS");
        const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(address);
        if (!m) throw new Error("CORE_ADDRESS is the core's host and federation port, e.g. geo.example.com:8841");
        const fingerprint = (process.env.CORE_FINGERPRINT?.trim() || invite?.fingerprint || required("CORE_FINGERPRINT")).toLowerCase();
        if (!/^sha384:[0-9a-f]{96}$/.test(fingerprint)) throw new Error("CORE_FINGERPRINT is sha384: and 96 hex digits, as the core shows it (in its log, or Nodes)");
        return {
          host: m[1],
          port: Number(m[2]),
          fingerprint,
          name: (process.env.NODE_NAME?.trim() || hostname()).slice(0, 64),
          contact: (process.env.NODE_CONTACT?.trim() ?? "").slice(0, 200),
          invite: invite?.secret ?? "",
        };
      })()
    : null;
