import { base64ToBytes, bytesToBase64 } from "../core/base64";
import { camelize, KEEP } from "../core/case";
import type { WebhookEvent } from "../types/webhook-events";

/** Why a webhook did not verify. */
export type WebhookVerificationReason =
  | "missing_headers"
  | "invalid_timestamp"
  | "timestamp_too_old"
  | "timestamp_too_new"
  | "invalid_secret"
  | "invalid_signature"
  | "invalid_payload";

export class WebhookVerificationError extends Error {
  override readonly name = "WebhookVerificationError";
  readonly reason: WebhookVerificationReason;

  constructor(reason: WebhookVerificationReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

/** A Fetch `Headers`, or a plain object such as Node's `req.headers` (any letter case). */
export type WebhookHeaders = { get(name: string): string | null } | Record<string, string | string[] | null | undefined>;

export interface VerifyWebhookParams {
  /** The raw request body, exactly as received: do not parse and re-serialize it. */
  payload: string | Uint8Array;
  headers: WebhookHeaders;
  /** The endpoint's signing secret, `whsec_...`. */
  secret: string;
  /** Seconds the timestamp may differ from now. Default 300 (5 minutes). */
  tolerance?: number;
}

export interface SignWebhookParams {
  /** The `webhook-id`. */
  id: string;
  /** Unix seconds, the `webhook-timestamp`. */
  timestamp: number;
  payload: string | Uint8Array;
  secret: string;
}

const encoder = new TextEncoder();

function headerValues(headers: WebhookHeaders, name: string): string[] {
  if (typeof (headers as { get?: unknown }).get === "function") {
    const val = (headers as { get(name: string): string | null }).get(name);
    if (val === null) return [];
    // WHATWG Fetch `Headers.prototype.get` joins repeated header lines with `, `.
    if (name === "webhook-signature") {
      return val.replace(/([A-Za-z0-9]+,[^\s,]+)\s*,\s*(?=[A-Za-z0-9]+,)/g, "$1 ").split(/\s+/);
    }
    return val.includes(",") ? val.split(",") : [val];
  }
  const out: string[] = [];
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name || value == null) continue;
    if (Array.isArray(value)) out.push(...value);
    else out.push(value);
  }
  return out;
}

function secretBytes(secret: string): Uint8Array {
  const raw = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  try {
    const bytes = base64ToBytes(raw);
    if (bytes.length > 0) return bytes;
  } catch {
    // reported below
  }
  throw new WebhookVerificationError("invalid_secret", "The signing secret is not a whsec_ secret (base64 after the prefix).");
}

// In a variable so bundlers leave it alone: only a Node.js without a global Web Crypto takes this path.
const NODE_CRYPTO = "node:crypto";

async function subtle(): Promise<SubtleCrypto> {
  const api = (globalThis as { crypto?: Crypto }).crypto?.subtle;
  if (api) return api;
  try {
    const nodeCrypto: { webcrypto: Crypto } = await import(/* webpackIgnore: true */ /* @vite-ignore */ NODE_CRYPTO);
    return nodeCrypto.webcrypto.subtle;
  } catch {
    throw new Error("Web Crypto (globalThis.crypto.subtle) is not available in this runtime.");
  }
}

async function hmac(key: Uint8Array, id: string, timestamp: string, payload: string | Uint8Array): Promise<Uint8Array> {
  const prefix = encoder.encode(`${id}.${timestamp}.`);
  const body = typeof payload === "string" ? encoder.encode(payload) : payload;
  const message = new Uint8Array(prefix.length + body.length);
  message.set(prefix);
  message.set(body, prefix.length);
  const api = await subtle();
  const cryptoKey = await api.importKey("raw", key as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await api.sign("HMAC", cryptoKey, message as BufferSource));
}

/** Compares in time that depends only on the lengths. */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] as number) ^ (b[i] as number);
  return diff === 0;
}

/** The `webhook-signature` value (`v1,<base64>`) for a payload: for your tests, or to sign your own events. */
export async function signWebhook({ id, timestamp, payload, secret }: SignWebhookParams): Promise<string> {
  return `v1,${bytesToBase64(await hmac(secretBytes(secret), id, String(timestamp), payload))}`;
}

/**
 * Verify a webhook request (Standard Webhooks) and return its event. Throws a `WebhookVerificationError` with a
 * `reason` when the headers are missing, the timestamp is outside `tolerance`, or no `v1` signature matches.
 */
export async function verifyWebhook({ payload, headers, secret, tolerance = 300 }: VerifyWebhookParams): Promise<WebhookEvent> {
  const ids = headerValues(headers, "webhook-id");
  const timestamps = headerValues(headers, "webhook-timestamp");
  const signature = headerValues(headers, "webhook-signature").join(" ");
  if (ids.length === 0 || timestamps.length === 0 || !signature.trim()) {
    throw new WebhookVerificationError("missing_headers", "webhook-id, webhook-timestamp and webhook-signature are required.");
  }
  if (ids.length > 1) {
    throw new WebhookVerificationError("invalid_signature", "webhook-id must not appear more than once.");
  }
  if (timestamps.length > 1) {
    throw new WebhookVerificationError("invalid_timestamp", "webhook-timestamp must not appear more than once.");
  }
  const id = ids[0] ?? "";
  const timestamp = timestamps[0] ?? "";
  if (!id || !timestamp) {
    throw new WebhookVerificationError("missing_headers", "webhook-id, webhook-timestamp and webhook-signature are required.");
  }
  if (/[,\s]/.test(id)) {
    throw new WebhookVerificationError("invalid_signature", "webhook-id must not appear more than once.");
  }
  if (!/^\d+$/.test(timestamp)) throw new WebhookVerificationError("invalid_timestamp", "webhook-timestamp is not Unix seconds.");
  const age = Math.floor(Date.now() / 1000) - Number(timestamp);
  if (age > tolerance)
    throw new WebhookVerificationError("timestamp_too_old", `The webhook is ${age} s old; the tolerance is ${tolerance} s.`);
  if (-age > tolerance)
    throw new WebhookVerificationError("timestamp_too_new", `The webhook is ${-age} s in the future; the tolerance is ${tolerance} s.`);

  const expected = await hmac(secretBytes(secret), id, timestamp, payload);
  const normalizedSignature = signature.replace(/([A-Za-z0-9]+,[^\s,]+)\s*,\s*(?=[A-Za-z0-9]+,)/g, "$1 ");
  let matched = false;
  for (const entry of normalizedSignature.split(/\s+/)) {
    const [version, value] = entry.split(",", 2);
    if (version !== "v1" || !value) continue;
    let candidate: Uint8Array;
    try {
      candidate = base64ToBytes(value);
    } catch {
      continue;
    }
    if (timingSafeEqual(candidate, expected)) matched = true;
  }
  if (!matched) throw new WebhookVerificationError("invalid_signature", "No v1 signature in webhook-signature matches the payload.");

  let event: unknown;
  try {
    event = JSON.parse(typeof payload === "string" ? payload : new TextDecoder().decode(payload));
  } catch {
    throw new WebhookVerificationError("invalid_payload", "The payload is not JSON.");
  }
  if (!event || typeof event !== "object" || typeof (event as { type?: unknown }).type !== "string") {
    throw new WebhookVerificationError("invalid_payload", "The payload is not an event ({ type, created_at, data }).");
  }
  return camelize<WebhookEvent>(event, KEEP.webhookEvent);
}
