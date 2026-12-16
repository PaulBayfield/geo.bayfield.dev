// The identities of the core and of each node: an ML-DSA-65 key pair (FIPS 204) and a self-signed
// X.509 certificate for it, used for mutual TLS between them. Nobody vouches for these certificates:
// each side pins the other's fingerprint (SHA-384 of the certificate), the node from its invite or
// configuration, the core when an admin approves the node.
//
// Node can make ML-DSA keys and sign with them, but not write certificates, so the few DER structures
// a certificate needs are built here (RFC 5280; the algorithm identifier from RFC 9881).
//
// The identity is kept in the database (table `identity`), so a container needs no volume of its own.

import { X509Certificate, createHash, createPrivateKey, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { sql } from "../db.ts";

/** id-ml-dsa-65 (NIST CSOR). Its AlgorithmIdentifier has no parameters. */
const ML_DSA_65 = "2.16.840.1.101.3.4.3.18";
const COMMON_NAME = "2.5.4.3";

// ---------- DER ----------

function der(tag: number, ...content: Buffer[]): Buffer {
  const body = Buffer.concat(content);
  const n = body.length;
  const length = n < 0x80 ? Buffer.from([n]) : (() => {
    const bytes: number[] = [];
    for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff);
    return Buffer.from([0x80 | bytes.length, ...bytes]);
  })();
  return Buffer.concat([Buffer.from([tag]), length, body]);
}

const sequence = (...items: Buffer[]) => der(0x30, ...items);
const set = (...items: Buffer[]) => der(0x31, ...items);
const utf8 = (s: string) => der(0x0c, Buffer.from(s, "utf8"));
/** A positive INTEGER (a leading zero when the first bit is set, so it isn't read as negative). */
const integer = (b: Buffer) => der(0x02, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b);
const bitString = (b: Buffer) => der(0x03, Buffer.from([0]), b);

function oid(dotted: string): Buffer {
  const [a, b, ...rest] = dotted.split(".").map(Number);
  const bytes = [a * 40 + b];
  for (const n of rest) {
    const groups = [n & 0x7f];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) groups.unshift((v & 0x7f) | 0x80);
    bytes.push(...groups);
  }
  return der(0x06, Buffer.from(bytes));
}

/** UTCTime until 2049, GeneralizedTime after (RFC 5280 §4.1.2.5). */
function time(d: Date): Buffer {
  const iso = d.toISOString().replace(/[-:T]/g, "").slice(0, 14) + "Z";
  return d.getUTCFullYear() < 2050 ? der(0x17, Buffer.from(iso.slice(2))) : der(0x18, Buffer.from(iso));
}

// ---------- Certificates ----------

/** A self-signed ML-DSA-65 certificate for `key`, valid from an hour ago, without an end (RFC 5280's 9999-12-31). */
export function selfSigned(key: KeyObject, publicKey: KeyObject, commonName: string): Buffer {
  const algorithm = sequence(oid(ML_DSA_65));
  const name = sequence(set(sequence(oid(COMMON_NAME), utf8(commonName))));
  const serial = randomBytes(16);
  serial[0] &= 0x7f;
  const tbs = sequence(
    der(0xa0, integer(Buffer.from([2]))), // v3
    integer(serial),
    algorithm,
    name,
    sequence(time(new Date(Date.now() - 3600_000)), der(0x18, Buffer.from("99991231235959Z"))),
    name,
    publicKey.export({ type: "spki", format: "der" }),
  );
  return sequence(tbs, algorithm, bitString(sign(null, tbs, key)));
}

export const pem = (certificate: Buffer) =>
  `-----BEGIN CERTIFICATE-----\n${certificate.toString("base64").match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----\n`;

/** "sha384:" and the certificate's SHA-384, in hex: what each side pins. */
export const fingerprint = (certificate: Buffer) => `sha384:${createHash("sha384").update(certificate).digest("hex")}`;

// ---------- This server's identity ----------

export interface Identity {
  /** PEM, PKCS #8. */
  key: string;
  /** DER. */
  certificate: Buffer;
  fingerprint: string;
}

let identity: Identity | null = null;

/** This server's key and certificate: made on first start, then read back from the database. */
export async function ownIdentity(commonName: string): Promise<Identity> {
  if (identity) return identity;
  const [row] = await sql<{ privateKey: string; certificate: Buffer }[]>`SELECT private_key, certificate FROM identity`;
  if (row) {
    identity = { key: row.privateKey, certificate: row.certificate, fingerprint: fingerprint(row.certificate) };
    return identity;
  }
  const pair = generateKeyPairSync("ml-dsa-65");
  const certificate = selfSigned(pair.privateKey, pair.publicKey, commonName);
  const key = pair.privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  // Two servers starting at once on one database: the first one's identity wins.
  await sql`INSERT INTO identity (private_key, certificate) VALUES (${key}, ${certificate}) ON CONFLICT DO NOTHING`;
  identity = null;
  return ownIdentity(commonName);
}

/** Stops the server when this runtime can't do what the link needs (Node 24 with OpenSSL 3.5 or newer). */
export function checkPostQuantum() {
  const [major, minor] = (process.versions.openssl ?? "0.0").split(".").map(Number);
  try {
    if (major < 3 || (major === 3 && minor < 5)) throw new Error(`OpenSSL ${process.versions.openssl}`);
    const pair = generateKeyPairSync("ml-dsa-65");
    const cert = new X509Certificate(selfSigned(pair.privateKey, pair.publicKey, "check"));
    if (!cert.verify(pair.publicKey)) throw new Error("a certificate that doesn't verify");
    createPrivateKey(pair.privateKey.export({ type: "pkcs8", format: "pem" }));
  } catch (e) {
    throw new Error(`The link between nodes and the core needs ML-DSA and ML-KEM (OpenSSL 3.5+): this runtime has ${e instanceof Error ? e.message : e}`);
  }
}
