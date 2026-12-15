// The SDK speaks camelCase; the API speaks snake_case. Every key is converted, except inside the free-form maps the
// API stores as given (contact `properties`, email `headers`, template `variables`, segment `filter`, event and
// delivery `payload`, delivery-event `data`). Those are named precisely by path, per operation, so a key such as
// `first_name` inside your own data is never rewritten, in either direction.
//
// A path is a dot-separated list of keys; `*` matches any array item or key. Paths are matched against the keys as
// they are before conversion (these segments are single words, so the same either way).
export type KeepPaths = readonly string[];

const toCamelKey = (key: string): string => key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const toSnakeKey = (key: string): string => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

// JSON-like objects only (also from another realm); Dates, bytes, Blobs and class instances pass through.
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || Object.getPrototypeOf(proto) === null;
}

type Patterns = readonly (readonly string[])[];

// The patterns that continue below `segment` (null for an array item); `kept` when one of them ends there.
function descend(patterns: Patterns, segment: string | null): { kept: boolean; rest: Patterns } {
  let kept = false;
  const rest: (readonly string[])[] = [];
  for (const p of patterns) {
    const head = p[0];
    if (head !== "*" && head !== segment) continue;
    if (p.length === 1) kept = true;
    else rest.push(p.slice(1));
  }
  return { kept, rest };
}

function convert(value: unknown, key: (k: string) => string, dates: boolean, patterns: Patterns): unknown {
  if (Array.isArray(value)) {
    const { kept, rest } = descend(patterns, null);
    return value.map((v) => (kept ? v : convert(v, key, dates, rest)));
  }
  if (dates && value instanceof Date) return value.toISOString();
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    const { kept, rest } = descend(patterns, k);
    out[key(k)] = kept ? v : convert(v, key, dates, rest);
  }
  return out;
}

const compile = (keep: KeepPaths): Patterns => keep.map((p) => p.split("."));

// API response (snake_case) to SDK shape (camelCase), leaving the values at `keep` as they are.
export const camelize = <T>(value: unknown, keep: KeepPaths = []): T => convert(value, toCamelKey, false, compile(keep)) as T;

// SDK input (camelCase) to API body (snake_case), leaving the values at `keep` as they are. Dates become ISO 8601
// strings and undefined keys are dropped (inside kept values too, by JSON.stringify).
export const snakify = (value: unknown, keep: KeepPaths = []): unknown => convert(value, toSnakeKey, true, compile(keep));

// The same paths inside each item of a list response (`{ data: [...] }`).
export const inList = (keep: KeepPaths): KeepPaths => keep.map((p) => `data.*.${p}`);

// The same paths inside each item of an array body.
export const inArray = (keep: KeepPaths): KeepPaths => keep.map((p) => `*.${p}`);

// Free-form maps, by schema (the OpenAPI document's `additionalProperties`).
export const KEEP: {
  readonly contact: KeepPaths;
  readonly segment: KeepPaths;
  readonly receivedEmailDetail: KeepPaths;
  readonly simulateEmail: KeepPaths;
  readonly sandboxEmail: KeepPaths;
  readonly emailDetail: KeepPaths;
  readonly webhookDelivery: KeepPaths;
  readonly sendEmail: KeepPaths;
  readonly event: KeepPaths;
  readonly webhookEvent: KeepPaths;
} = {
  contact: ["properties"],
  segment: ["filter"],
  receivedEmailDetail: ["headers"],
  simulateEmail: ["variables"],
  sandboxEmail: ["event.data"],
  emailDetail: ["events.*.data"],
  webhookDelivery: ["payload"],
  sendEmail: ["headers", "template.variables"],
  event: ["payload"],
  // Webhook events: contact `properties`, and the delivery report in `event`, passed through from the mail transport.
  webhookEvent: ["data.properties", "data.event"],
};
