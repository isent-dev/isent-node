import { IsentError } from "./core/errors";
import { type FetchLike, HttpClient } from "./core/http";
import { ApiKeys } from "./resources/api-keys";
import { Broadcasts } from "./resources/broadcasts";
import { Contacts } from "./resources/contacts";
import { Domains } from "./resources/domains";
import { Emails } from "./resources/emails";
import { Events } from "./resources/events";
import { ReceivedEmails } from "./resources/received-emails";
import { Segments } from "./resources/segments";
import { Suppressions } from "./resources/suppressions";
import { Templates } from "./resources/templates";
import { Topics } from "./resources/topics";
import { Webhooks } from "./resources/webhooks";
import type { RequestOptions, Result } from "./types/common";

export const DEFAULT_BASE_URL = "https://api.isent.dev/v1";

export interface IsentOptions<TThrow extends boolean = boolean> {
  /** Default https://api.isent.dev/v1, or the ISENT_BASE_URL environment variable. */
  baseUrl?: string;
  /** Milliseconds per attempt. Default 30000. */
  timeout?: number;
  /** Retries after the first attempt, for GETs and idempotent sends only. Default 2. */
  maxRetries?: number;
  /** A fetch implementation. Default the global fetch. */
  fetch?: FetchLike;
  /** Headers sent with every request, but an `Idempotency-Key` (pass `idempotencyKey` to a send instead). */
  headers?: Record<string, string>;
  /** Throw an IsentError instead of resolving `{ data: null, error }`. */
  throwOnError?: TThrow;
}

/** Any API operation, as `Isent#request` sends it. */
export interface RawRequest {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  /** The path after the base URL, starting with `/`, with path parameters already encoded: `/emails/em_123/cancel`. */
  path: string;
  /** Query parameters as the API names them (snake_case); undefined and null values are left out. */
  query?: Record<string, string | number | boolean | null | undefined>;
  /** The JSON body as the API takes it (snake_case), sent as given. */
  body?: unknown;
  /**
   * The operation takes an `Idempotency-Key` (`POST /emails`, `/emails/batch`, `/events`): one is generated unless
   * you pass `idempotencyKey`, and the request is retried like the resource methods.
   */
  idempotent?: boolean;
}

let warnedBrowser = false;

// Reads an environment variable on Node, Bun and Deno (with --allow-env); undefined elsewhere.
function env(name: string): string | undefined {
  try {
    const g = globalThis as {
      process?: { env?: Record<string, string | undefined> };
      Deno?: { env: { get(name: string): string | undefined } };
    };
    return g.process?.env?.[name] ?? g.Deno?.env.get(name) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * The isent API client.
 *
 *   const isent = new Isent("is_live_...");
 *   const { data, error } = await isent.emails.send({ from, to, subject, html });
 */
export class Isent<TThrow extends boolean = false> {
  readonly receivedEmails: ReceivedEmails<TThrow>;
  readonly emails: Emails<TThrow>;
  readonly domains: Domains<TThrow>;
  readonly apiKeys: ApiKeys<TThrow>;
  readonly contacts: Contacts<TThrow>;
  readonly segments: Segments<TThrow>;
  readonly topics: Topics<TThrow>;
  readonly broadcasts: Broadcasts<TThrow>;
  readonly templates: Templates<TThrow>;
  readonly events: Events<TThrow>;
  readonly webhooks: Webhooks<TThrow>;
  readonly suppressions: Suppressions<TThrow>;
  readonly #http: HttpClient;

  /** @param apiKey An `is_live_` or `is_test_` key. Default: the ISENT_API_KEY environment variable. */
  constructor(apiKey?: string, options: IsentOptions<TThrow> = {}) {
    const key = apiKey ?? env("ISENT_API_KEY");
    if (!key) {
      throw new IsentError({
        name: "missing_api_key",
        message: "Missing API key. Pass it to new Isent(apiKey) or set the ISENT_API_KEY environment variable.",
        statusCode: null,
      });
    }
    if (!options.fetch && typeof globalThis.fetch !== "function") {
      throw new Error("No global fetch in this runtime (Node 18 or later has one). Pass options.fetch.");
    }
    const g = globalThis as { window?: unknown; document?: unknown };
    if (!warnedBrowser && typeof g.window !== "undefined" && typeof g.document !== "undefined") {
      warnedBrowser = true;
      console.warn(
        "isent: this client is running in a browser, which exposes your API key to anyone who opens the page. Call isent from your server.",
      );
    }
    let baseUrl = options.baseUrl || env("ISENT_BASE_URL") || DEFAULT_BASE_URL;
    while (baseUrl.endsWith("/")) baseUrl = baseUrl.slice(0, -1);
    const http = new HttpClient({
      apiKey: key,
      baseUrl,
      timeout: options.timeout ?? 30_000,
      maxRetries: options.maxRetries ?? 2,
      fetch: options.fetch,
      headers: options.headers ?? {},
      throwOnError: options.throwOnError === true,
    });
    this.#http = http;
    this.receivedEmails = new ReceivedEmails(http);
    this.emails = this.createEmails(http);
    this.domains = new Domains(http);
    this.apiKeys = new ApiKeys(http);
    this.contacts = new Contacts(http);
    this.segments = new Segments(http);
    this.topics = new Topics(http);
    this.broadcasts = new Broadcasts(http);
    this.templates = new Templates(http);
    this.events = new Events(http);
    this.webhooks = new Webhooks(http);
    this.suppressions = new Suppressions(http);
  }

  /**
   * Call any operation by method and path, with the API's own JSON (snake_case) in and out: nothing is converted,
   * and attachments are not encoded. Retries, idempotency keys, the timeout and errors work as in the resource
   * methods. For generic tools and proxies; prefer the resources.
   *
   *   const { data } = await isent.request({ method: "GET", path: "/emails", query: { limit: 5 } });
   */
  async request<T = unknown>(request: RawRequest, options?: RequestOptions): Result<T, TThrow> {
    // As the URL parser reads a segment: tabs and newlines dropped, "%2e" a dot, a backslash a separator.
    const dots = request.path
      .split(/[?#]/)[0]
      ?.split(/[/\\]/)
      .map((segment) => segment.replace(/[\t\n\r]/g, "").replace(/%2e/gi, "."))
      .some((segment) => segment === "." || segment === "..");
    if (!request.path.startsWith("/") || request.path.startsWith("//") || dots) {
      const error = new IsentError({
        name: "unknown_error",
        message: `request() takes a path under the base URL, starting with a single "/", without "." or ".." segments (got ${JSON.stringify(request.path)}).`,
        statusCode: null,
      });
      return this.#http.fail(error) as Awaited<Result<T, TThrow>>;
    }
    const { method, path, query, body, idempotent } = request;
    return (await this.#http.request<T>({ method, path, query, body, idempotent, raw: true }, options)) as Awaited<Result<T, TThrow>>;
  }

  /** The emails resource; `isent/react` swaps in one that renders `react`. */
  protected createEmails(http: HttpClient): Emails<TThrow> {
    return new Emails(http);
  }
}
