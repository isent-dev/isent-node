import type { IsentResponse, RequestOptions, ResponseHeaders } from "../types/common";
import type { IsentErrorName } from "../types/errors";
import { VERSION } from "../version";
import { camelize, type KeepPaths, snakify } from "./case";
import { IsentError } from "./errors";
import { secureRandomReady, uuidv7 } from "./uuid";

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface ClientConfig {
  apiKey: string;
  baseUrl: string;
  timeout: number;
  maxRetries: number;
  fetch: FetchLike | undefined;
  headers: Record<string, string>;
  throwOnError: boolean;
}

export interface RequestSpec {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  /** camelCase query parameters; undefined values are left out. */
  query?: object;
  /** camelCase body, converted to snake_case. */
  body?: unknown;
  /** The operation takes an Idempotency-Key: one is generated unless the caller passes `idempotencyKey`. */
  idempotent?: boolean;
  /** Free-form maps in the body, sent without key conversion (see core/case.ts). */
  keepBody?: KeepPaths;
  /** Free-form maps in the response, returned without key conversion. */
  keepResponse?: KeepPaths;
  /** Send the query and body, and return the response, exactly as given: no case conversion (`Isent#request`). */
  raw?: boolean;
  /** Return successful downloads as bytes. API errors still use JSON. */
  binary?: boolean;
}

// Backoff: full jitter over 0.5 s, 1 s, 2 s ... capped at 8 s. A retry-after over 60 s is not waited for.
const BACKOFF_BASE_MS = 500;
const BACKOFF_CAP_MS = 8_000;
const MAX_RETRY_AFTER_MS = 60_000;

const MONTHS = "JanFebMarAprMayJunJulAugSepOctNovDec";
const HTTP_DATE = /^[A-Z][a-z]+(?:, (\d\d)[ -](\w{3})[ -](\d\d|\d{4}) | (\w{3}) ([ \d]\d) )(\d\d):(\d\d):(\d\d)(?: GMT| (\d{4}))$/;

// An HTTP date (any RFC 9110 form) in ms since the epoch, read as GMT. RFC 850 years: at most 50 ahead.
export function parseHttpDate(value: string, now: number = Date.now()): number | undefined {
  const m = HTTP_DATE.exec(value) ?? [];
  const yy = m[3] ?? m[9] ?? "";
  const month = MONTHS.indexOf(m[2] ?? m[4] ?? "?") / 3;
  if (!m[3] === !m[9] || month % 1) return undefined;
  const latest = new Date(now).getUTCFullYear() + 50;
  const year = yy.length > 2 ? +yy : latest - ((latest - +yy) % 100);
  return Date.UTC(year, month, Number(m[1] ?? m[5]), Number(m[6]), Number(m[7]), Number(m[8]));
}

// `retry-after` in milliseconds, from decimal seconds (not 0x10 or 1e3) or an HTTP date.
export function parseRetryAfter(value: string | undefined | null, now: number = Date.now()): number | undefined {
  const text = value?.trim() ?? "";
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text) * 1000;
  const date = parseHttpDate(text, now);
  return date === undefined ? undefined : Math.max(0, date - now);
}

export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  return Math.floor(random() * Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** attempt));
}

// `@` and `+` stay readable in paths (contacts and suppressions by email address).
export const encodePath = (segment: string): string => encodeURIComponent(segment).replace(/%40/g, "@").replace(/%2B/g, "+");

// The first empty, `.` or `..` segment of a path, if any. URL parsers drop or resolve those (`/emails/..` is `/`), so
// a request with one would reach another endpoint than the method names.
export function badSegment(path: string): string | undefined {
  return path
    .split("?")[0]
    ?.split("/")
    .slice(1)
    .find((segment) => segment === "" || segment === "." || segment === "..");
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

function headersOf(response: Response): ResponseHeaders {
  const out: ResponseHeaders = {};
  response.headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

const requestIdOf = (headers: ResponseHeaders): string | null => headers["x-request-id"] ?? headers["x-vercel-id"] ?? null;

function apiError(status: number, statusText: string, body: unknown, headers: ResponseHeaders): IsentError {
  const shaped = body as { name?: unknown; message?: unknown } | undefined;
  if (shaped && typeof shaped.name === "string" && typeof shaped.message === "string") {
    // statusCode is the HTTP status: the body's copy of it is not trusted (mocks and proxies get it wrong).
    return new IsentError({
      name: shaped.name as IsentErrorName,
      message: shaped.message,
      statusCode: status,
      requestId: requestIdOf(headers),
    });
  }
  return new IsentError({
    name: "unknown_error",
    message: `The API answered ${status}${statusText ? ` ${statusText}` : ""} without an error body.`,
    statusCode: status,
    requestId: requestIdOf(headers),
  });
}

type Attempt =
  | { kind: "response"; status: number; result: IsentResponse<unknown>; retryAfter: number | undefined }
  | { kind: "failure"; error: IsentError; retryable: boolean };

export class HttpClient {
  // The client's settings, without the API key: that lives in a private field, so no string form shows it.
  readonly config: Omit<ClientConfig, "apiKey">;
  readonly #apiKey: string;

  constructor({ apiKey, ...config }: ClientConfig) {
    this.#apiKey = apiKey;
    this.config = config;
  }

  // An error result without a request (or the error thrown, with throwOnError).
  fail(error: IsentError): IsentResponse<never> {
    if (this.config.throwOnError) throw error;
    return { data: null, error, headers: null };
  }

  async request<T>(spec: RequestSpec, options: RequestOptions = {}): Promise<IsentResponse<T>> {
    const result = (await this.send(spec, options)) as IsentResponse<T>;
    if (result.error && this.config.throwOnError) throw result.error;
    return result;
  }

  // Non-throwing internal path used by transports (e.g. Nodemailer) that distinguish SDK results from caller throws.
  async requestResult<T>(spec: RequestSpec, options: RequestOptions = {}): Promise<IsentResponse<T>> {
    return (await this.send(spec, options)) as IsentResponse<T>;
  }

  private url(spec: RequestSpec): string {
    let url = `${this.config.baseUrl}${spec.path}`;
    if (spec.query) {
      const search = new URLSearchParams();
      const query = spec.raw ? spec.query : snakify(spec.query);
      for (const [key, value] of Object.entries(query as Record<string, unknown>)) {
        if (value !== undefined && value !== null) search.set(key, String(value));
      }
      const encoded = search.toString();
      if (encoded) url += `?${encoded}`;
    }
    return url;
  }

  private async send(spec: RequestSpec, options: RequestOptions): Promise<IsentResponse<unknown>> {
    if (!spec.raw && badSegment(spec.path) !== undefined) {
      const error = new IsentError({
        name: "validation_error",
        message: `An id in the path ${JSON.stringify(spec.path)} is empty, "." or "..": nothing was sent.`,
        statusCode: null,
      });
      return { data: null, error, headers: null };
    }
    // Only idempotent operations get a key, from this call or generated: a client-wide one would replay every send.
    const defaults = lower(this.config.headers);
    const extra = lower(options.headers);
    const perCall = extra["idempotency-key"];
    delete defaults["idempotency-key"];
    delete extra["idempotency-key"];
    // A blank key counts as none: one is generated, so a retried send always carries a key.
    let idempotencyKey: string | undefined;
    if (spec.idempotent) {
      idempotencyKey = nonBlank(options.idempotencyKey) ?? nonBlank(perCall);
      if (idempotencyKey === undefined) {
        try {
          await secureRandomReady();
          idempotencyKey = uuidv7();
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : String(cause);
          return { data: null, error: new IsentError({ name: "unknown_error", message, statusCode: null, cause }), headers: null };
        }
      }
    }
    const headers: Record<string, string> = {
      accept: spec.binary ? "application/octet-stream" : "application/json",
      "user-agent": `isent-typescript/${VERSION}`,
      ...defaults,
      ...extra,
      authorization: `Bearer ${this.#apiKey}`,
    };
    if (spec.body !== undefined) headers["content-type"] = "application/json";
    if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
    let serializedBody: string | undefined;
    if (spec.body !== undefined) {
      try {
        serializedBody = JSON.stringify(spec.raw ? spec.body : snakify(spec.body, spec.keepBody));
      } catch {
        return {
          data: null,
          error: new IsentError({ name: "validation_error", message: "Could not serialize the request body.", statusCode: null }),
          headers: null,
        };
      }
    }
    const init: RequestInit = {
      method: spec.method,
      headers,
      // A redirect is never followed: the key would go to wherever it points. A 3xx answer is an error.
      redirect: "manual",
      body: serializedBody,
    };
    const url = this.url(spec);
    const retryable = spec.method === "GET" || idempotencyKey !== undefined;
    const timeout = options.timeout ?? this.config.timeout;

    for (let attempt = 0; ; attempt++) {
      const outcome = await this.attempt(url, init, timeout, options.signal, spec);
      const canRetry = retryable && attempt < this.config.maxRetries;
      if (outcome.kind === "failure") {
        if (!(canRetry && outcome.retryable)) return { data: null, error: outcome.error, headers: null };
        await sleep(backoffDelay(attempt), options.signal);
      } else {
        const { status, result, retryAfter } = outcome;
        const transient = status === 429 || (status >= 500 && status !== 501);
        if (!(result.error && canRetry && transient) || (retryAfter ?? 0) > MAX_RETRY_AFTER_MS) return result;
        await sleep(retryAfter ?? backoffDelay(attempt), options.signal);
      }
      if (options.signal?.aborted) {
        return {
          data: null,
          error: new IsentError({ name: "aborted", message: "The request was aborted.", statusCode: null }),
          headers: null,
        };
      }
    }
  }

  private async attempt(
    url: string,
    init: RequestInit,
    timeout: number,
    signal: AbortSignal | undefined,
    spec: RequestSpec,
  ): Promise<Attempt> {
    if (signal?.aborted) {
      return {
        kind: "failure",
        retryable: false,
        error: new IsentError({ name: "aborted", message: "The request was aborted.", statusCode: null }),
      };
    }
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeout);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const fetchImpl = this.config.fetch ?? (globalThis.fetch as FetchLike);
      const response = await fetchImpl(url, { ...init, signal: controller.signal });
      const headers = headersOf(response);
      if (response.ok && spec.binary) {
        const data = new Uint8Array(await response.arrayBuffer());
        return { kind: "response", status: response.status, retryAfter: undefined, result: { data, error: null, headers } };
      }
      const text = await response.text();
      let body: unknown = null;
      let parsed = true;
      if (text.trim()) {
        try {
          body = JSON.parse(text);
        } catch {
          parsed = false;
        }
      }
      const retryAfter = parseRetryAfter(headers["retry-after"]);
      if (!response.ok) {
        return {
          kind: "response",
          status: response.status,
          retryAfter,
          result: { data: null, error: apiError(response.status, response.statusText, parsed ? body : undefined, headers), headers },
        };
      }
      if (!parsed) {
        const error = new IsentError({
          name: "unknown_error",
          message: "The API answered with a body that is not JSON.",
          statusCode: response.status,
          requestId: requestIdOf(headers),
        });
        return { kind: "response", status: response.status, retryAfter, result: { data: null, error, headers } };
      }
      return {
        kind: "response",
        status: response.status,
        retryAfter,
        result: { data: spec.raw ? body : camelize(body, spec.keepResponse), error: null, headers },
      };
    } catch (cause) {
      if (signal?.aborted) {
        return {
          kind: "failure",
          retryable: false,
          error: new IsentError({ name: "aborted", message: "The request was aborted.", statusCode: null, cause }),
        };
      }
      if (timedOut) {
        return {
          kind: "failure",
          retryable: true,
          error: new IsentError({ name: "timeout", message: `No answer within ${timeout} ms.`, statusCode: null, cause }),
        };
      }
      const detail = cause instanceof Error ? cause.message : String(cause);
      return {
        kind: "failure",
        retryable: true,
        error: new IsentError({ name: "network_error", message: `The request failed: ${detail}`, statusCode: null, cause }),
      };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
}

const nonBlank = (value: string | undefined): string | undefined => (value?.trim() ? value : undefined);

function lower(headers: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (headers) for (const [key, value] of Object.entries(headers)) out[key.toLowerCase()] = value;
  return out;
}
