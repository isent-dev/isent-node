import type { IsentError } from "../core/errors";

type CamelKey<S extends string> = S extends `${infer Head}_${infer Tail}` ? `${Head}${Capitalize<CamelKey<Tail>>}` : S;

type SnakeKey<S extends string> = S extends `${infer Head}${infer Tail}`
  ? `${Head extends Lowercase<Head> ? Head : `_${Lowercase<Head>}`}${SnakeKey<Tail>}`
  : S;

/**
 * A wire (snake_case) type as the SDK returns it (camelCase). Free-form maps are typed `Record<string, ...>`, whose
 * keys this leaves alone, as the client does.
 */
export type Camelize<T> = T extends readonly (infer U)[]
  ? Camelize<U>[]
  : T extends object
    ? { [K in keyof T as K extends string ? CamelKey<K> : K]: Camelize<T[K]> }
    : T;

/** An SDK (camelCase) input as it is sent on the wire (snake_case). Dates are sent as ISO 8601 strings. */
export type Snakify<T> = T extends Date
  ? string
  : T extends readonly (infer U)[]
    ? Snakify<U>[]
    : T extends object
      ? { [K in keyof T as K extends string ? SnakeKey<K> : K]: Snakify<T[K]> }
      : T;

/** A list as the API returns it. Paginated lists set `has_more`; the others always answer `false`. */
export interface WireList<T> {
  object: "list";
  has_more: boolean;
  data: T[];
}

/** A list: one page, newest first, for paginated operations; every item for the others. */
export interface List<T> {
  object: "list";
  /** More items follow: pass the last item's id as `after` (or use `iterate`). */
  hasMore: boolean;
  data: T[];
}

/** Query parameters of paginated lists. */
export interface PaginationParams {
  /** Items per page, 1 to 100. The API's default is 20. */
  limit?: number;
  /** Return items after this id: the last id of the previous page. */
  after?: string;
}

export type DeletableObject = "domain" | "api_key" | "contact" | "segment" | "topic" | "broadcast" | "template" | "webhook";

export interface WireDeletedObject<O extends DeletableObject = DeletableObject> {
  object: O;
  id: string;
  deleted: true;
}

/** What a delete returns. */
export interface DeletedObject<O extends DeletableObject = DeletableObject> {
  object: O;
  id: string;
  deleted: true;
}

/** Response headers, lowercased (`ratelimit-remaining`, `idempotent-replayed`, ...). */
export type ResponseHeaders = Record<string, string>;

/** Every method resolves to this: exactly one of `data` and `error` is null. */
export type IsentResponse<T> = SuccessResponse<T> | ErrorResponse;

export interface SuccessResponse<T> {
  data: T;
  error: null;
  headers: ResponseHeaders;
}

export interface ErrorResponse {
  data: null;
  error: IsentError;
  /** The error response's headers; null when no response arrived (network error, timeout, abort). */
  headers: ResponseHeaders | null;
}

/** What a method resolves to: with `throwOnError: true` errors are thrown, so `data` is always set. */
export type Result<T, TThrow extends boolean> = Promise<TThrow extends true ? SuccessResponse<T> : IsentResponse<T>>;

/** Per-request options, the last argument of every method. */
export interface RequestOptions {
  /**
   * `Idempotency-Key` for `emails.send`, `emails.batch` and `events.send`. The SDK sets a UUID v7 for you; pass your own
   * to make a retry from your side (a later process, a queue) return the first response instead of sending again.
   */
  idempotencyKey?: string;
  /** Aborts the request (and its retries). */
  signal?: AbortSignal;
  /** Milliseconds per attempt; overrides the client's `timeout`. */
  timeout?: number;
  /** Extra request headers for this call. */
  headers?: Record<string, string>;
}
