import type { Attachment, UrlAttachment } from "../types/emails";
import { toBase64 } from "./base64";
import { IsentError } from "./errors";
import type { FetchLike } from "./http";
import { withShownDebug } from "./redact";

/** An attachment as the API takes it (before snake_case). */
export interface EncodedAttachment {
  filename: string;
  /** Base64. */
  content: string;
  contentType?: string;
  contentId?: string;
}

// A specifier in a variable, so bundlers for edge runtimes leave this import alone (it fails there, with a clear error).
const NODE_FS = "node:fs/promises";

export interface OwnedDiag {
  readonly name: import("../types/errors").IsentErrorName;
  readonly message: string;
  readonly statusCode?: number | null;
}

export type OwnedMap = WeakMap<IsentError, OwnedDiag>;

export const freshError = ({ name, message, statusCode = null }: OwnedDiag): IsentError => new IsentError({ name, message, statusCode });

export const mintOwned = (owned: OwnedMap, name: OwnedDiag["name"], message: string): IsentError => {
  const diag: OwnedDiag = { name, message };
  const err = freshError(diag);
  owned.set(err, diag);
  return err;
};

export const readOwnedDiag = (owned: OwnedMap, err: unknown, fallbackMessage: string): OwnedDiag =>
  (typeof err === "object" && err !== null ? owned.get(err as IsentError) : undefined) ?? {
    name: "invalid_attachment",
    message: fallbackMessage,
  };

const invalid = (owned: OwnedMap, message: string): IsentError => mintOwned(owned, "invalid_attachment", message);

const boundaryError = (owned: OwnedMap, err: unknown, fallbackMessage: string): IsentError =>
  freshError(readOwnedDiag(owned, err, fallbackMessage));

async function withOwned<T>(fallback: string, fn: (owned: OwnedMap) => Promise<T>): Promise<T> {
  const owned: OwnedMap = new WeakMap();
  try {
    return await fn(owned);
  } catch (err) {
    throw boundaryError(owned, err, fallback);
  }
}

async function readPath(path: string, owned: OwnedMap): Promise<Uint8Array> {
  let fs: { readFile(path: string): Promise<Uint8Array> };
  try {
    fs = await import(/* webpackIgnore: true */ /* @vite-ignore */ NODE_FS);
  } catch {
    throw invalid(owned, "Reading an attachment from a file path needs Node.js, Bun or Deno. Pass its bytes as `content` instead.");
  }
  try {
    return await fs.readFile(path);
  } catch {
    throw invalid(owned, "Could not read the attachment file.");
  }
}

const lastSegment = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? "";

function urlFilename(url: URL): string {
  try {
    return decodeURIComponent(lastSegment(url.pathname));
  } catch {
    return lastSegment(url.pathname);
  }
}

/** The per-call controls a download honours: the request's `signal`, and `timeout` ms (the request's effective timeout). */
export interface AttachmentOptions {
  signal?: AbortSignal;
  /** Milliseconds per download. Default 30000. */
  timeout?: number;
}

const aborted = (owned: OwnedMap): IsentError => mintOwned(owned, "aborted", "The request was aborted.");

// The API's limit for an email's attachments (3 MB): a download stops past it.
export const MAX_ATTACHMENT_BYTES: number = 3 * 1024 * 1024;
// Redirects a download follows, each to http or https only.
const MAX_REDIRECTS = 10;

const isHttp = (url: URL): boolean => url.protocol === "http:" || url.protocol === "https:";

const httpStatus = (s: unknown): number => (Number.isInteger(s) && (s as number) >= 100 && (s as number) <= 999 ? (s as number) : 0);

// Origin only (no user info, path, query or fragment): signed or path-token URL credentials never enter errors.
const shown = (url: URL): string => url.origin;

const shownRaw = (raw: unknown): string => {
  try {
    const u = new URL(raw as string | URL);
    return isHttp(u) ? shown(u) : "<invalid-url>";
  } catch {
    return "<invalid-url>";
  }
};

/** Build an SDK-owned URL attachment whose debug output shows only the URL's origin. */
export function attachmentFromUrl(
  url: string | URL,
  options: Pick<UrlAttachment, "filename" | "contentType" | "contentId"> = {},
): UrlAttachment {
  const out: UrlAttachment = {
    url,
    ...(options.filename !== undefined ? { filename: options.filename } : {}),
    ...(options.contentType !== undefined ? { contentType: options.contentType } : {}),
    ...(options.contentId !== undefined ? { contentId: options.contentId } : {}),
  };
  return withShownDebug(
    out,
    () => ({
      url: shownRaw(out.url),
      ...(out.filename !== undefined ? { filename: out.filename } : {}),
      ...(out.contentType !== undefined ? { contentType: out.contentType } : {}),
    }),
    true,
  );
}

const fetchMsg = (url: URL, detail = ""): string => `Could not fetch the attachment ${shown(url)}${detail}.`;

const tooLarge = (url: URL, makeInvalid: (message: string) => IsentError): IsentError =>
  makeInvalid(`The attachment ${shown(url)} is larger than 3 MB, the API's limit for an email's attachments.`);

// The body, read until it ends or passes MAX_ATTACHMENT_BYTES (then the download is cancelled).
async function readCapped(response: Response, url: URL, makeInvalid: (message: string) => IsentError): Promise<Uint8Array> {
  if (Number(response.headers.get("content-length")) > MAX_ATTACHMENT_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw tooLarge(url, makeInvalid);
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_ATTACHMENT_BYTES) throw tooLarge(url, makeInvalid);
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_ATTACHMENT_BYTES) {
      await reader.cancel().catch(() => {});
      throw tooLarge(url, makeInvalid);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

// GETs the URL, following up to MAX_REDIRECTS redirects itself: each must stay on http or https, and never go from
// https to http.
async function follow(start: URL, fetchImpl: FetchLike, signal: AbortSignal, fail: (detail?: string) => IsentError): Promise<Response> {
  let url = start;
  for (let hops = 0; ; hops++) {
    const response = await fetchImpl(url.href, { method: "GET", signal, redirect: "manual" });
    if (response.type === "opaqueredirect") throw fail(": it redirects, and this runtime hides where to");
    const code = httpStatus(response.status);
    const location = code >= 300 && code < 400 ? response.headers.get("location") : null;
    if (location === null) return response;
    await response.body?.cancel().catch(() => {});
    if (hops >= MAX_REDIRECTS) throw fail(`: more than ${MAX_REDIRECTS} redirects`);
    let next: URL;
    try {
      next = new URL(location, url);
    } catch {
      throw fail(": it redirects to an invalid URL");
    }
    if (!isHttp(next) || (url.protocol === "https:" && next.protocol === "http:")) {
      throw fail(`: it redirects to ${next.protocol}//, which is not followed`);
    }
    url = next;
  }
}

async function fetchUrl(
  url: URL,
  fetchImpl: FetchLike,
  { signal, timeout = 30_000 }: AttachmentOptions,
  owned: OwnedMap,
): Promise<{ bytes: Uint8Array; contentType: string | undefined }> {
  if (signal?.aborted) throw aborted(owned);
  const fetchOwned: OwnedMap = new WeakMap();
  const localInvalid = (message: string): IsentError => invalid(fetchOwned, message);
  const fail = (detail = ""): IsentError => localInvalid(fetchMsg(url, detail));
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeout);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const response = await follow(url, fetchImpl, controller.signal, fail);
    const code = httpStatus(response.status);
    if (!response.ok || code < 200 || code >= 300) throw fail(code ? `: HTTP ${code}` : "");
    const type = response.headers.get("content-type")?.split(";")[0]?.trim();
    return { bytes: await readCapped(response, url, localInvalid), contentType: type || undefined };
  } catch (cause) {
    const diag = typeof cause === "object" && cause !== null ? fetchOwned.get(cause as IsentError) : undefined;
    if (diag) throw mintOwned(owned, diag.name, diag.message);
    if (signal?.aborted) throw aborted(owned);
    if (timedOut) {
      throw mintOwned(owned, "timeout", `Downloading the attachment ${shown(url)} took over ${timeout} ms.`);
    }
    throw invalid(owned, fetchMsg(url));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

const CONTENT_ERR = "Could not read the attachment content.";
const ATTACHMENTS_ERR = "Could not read the email attachments.";

async function encodeOne(
  attachment: Attachment,
  fetchImpl: FetchLike | undefined,
  options: AttachmentOptions,
  owned: OwnedMap,
): Promise<EncodedAttachment> {
  if (options.signal?.aborted) throw aborted(owned);
  if (!attachment || typeof attachment !== "object") throw invalid(owned, "An attachment needs `content`, `path` or `url`.");
  let filename: string | undefined;
  let contentType: string | undefined;
  let contentId: string | undefined;
  let rawPath: string | undefined;
  let rawUrl: string | undefined;
  let source: Extract<Attachment, { content: unknown }>["content"] | undefined;
  try {
    ({ filename, contentType, contentId } = attachment);
    rawPath = (attachment as { path?: string }).path;
    if (rawPath === undefined) {
      rawUrl = (attachment as { url?: string }).url;
      if (rawUrl === undefined) source = (attachment as { content?: typeof source }).content;
    }
  } catch {
    throw invalid(owned, CONTENT_ERR);
  }
  if ((contentType !== undefined && typeof contentType !== "string") || (contentId !== undefined && typeof contentId !== "string"))
    throw invalid(owned, CONTENT_ERR);
  let content: string;
  let urlDerived = false;
  if (rawPath !== undefined) {
    if (typeof rawPath !== "string") throw invalid(owned, "Could not read the attachment file.");
    content = await toBase64(await readPath(rawPath, owned));
    filename ??= lastSegment(rawPath);
  } else if (rawUrl !== undefined) {
    let url: URL;
    try {
      url = new URL(rawUrl as string | URL);
    } catch {
      throw invalid(owned, "An attachment URL (<invalid-url>) is not an absolute URL.");
    }
    if (!isHttp(url)) throw invalid(owned, "An attachment URL (<invalid-url>) is not an http(s) URL.");
    const fetched = await fetchUrl(url, fetchImpl ?? (globalThis.fetch as FetchLike), options, owned);
    content = await toBase64(fetched.bytes);
    if (filename === undefined) {
      filename = urlFilename(url);
      urlDerived = filename !== "";
    }
    contentType ??= fetched.contentType;
  } else if (source !== undefined) {
    let badType = false;
    try {
      const isBlob = typeof Blob !== "undefined" && source instanceof Blob;
      if (
        typeof source !== "string" &&
        !(source instanceof Uint8Array) &&
        !(source instanceof ArrayBuffer) &&
        !isBlob &&
        !ArrayBuffer.isView(source)
      ) {
        badType = true;
        throw 0;
      }
      content = await toBase64(source);
      if (isBlob) {
        const blobName = (source as Blob & { name?: unknown }).name;
        if (filename === undefined && typeof blobName === "string") filename = blobName;
        const blobType = (source as Blob).type;
        if (contentType === undefined && typeof blobType === "string" && blobType) contentType = blobType;
      }
    } catch {
      throw invalid(owned, badType ? "Attachment content must be a base64 string, Uint8Array, ArrayBuffer or Blob." : CONTENT_ERR);
    }
  } else {
    throw invalid(owned, "An attachment needs `content`, `path` or `url`.");
  }
  if (!filename || typeof filename !== "string") throw invalid(owned, "An attachment needs a `filename`.");
  const encoded: EncodedAttachment = { filename, content };
  if (contentType) encoded.contentType = contentType;
  if (contentId !== undefined) encoded.contentId = contentId;
  return withShownDebug(
    encoded,
    () => ({
      filename: urlDerived ? "[from-url]" : filename,
      content: `<${content.length} base64 chars>`,
      ...(contentType ? { contentType } : {}),
    }),
    false,
  );
}

/** Encode one attachment (`content`, `path` or `url`) to base64; downloads honour `signal` and `timeout`. */
export function encodeAttachment(
  attachment: Attachment,
  fetchImpl?: FetchLike,
  options: AttachmentOptions = {},
): Promise<EncodedAttachment> {
  return withOwned(CONTENT_ERR, (owned) => encodeOne(attachment, fetchImpl, options, owned));
}

async function encodeAttachmentsInner<P extends { attachments?: readonly Attachment[] }>(
  params: P,
  fetchImpl: FetchLike | undefined,
  options: AttachmentOptions,
  owned: OwnedMap,
): Promise<Omit<P, "attachments"> & { attachments?: EncodedAttachment[] }> {
  if (!params || typeof params !== "object") throw 0;
  const copy = { ...params } as Omit<P, "attachments">;
  const raw = (copy as { attachments?: unknown }).attachments;
  let list: Attachment[] | undefined;
  if (raw != null) {
    if (!Array.isArray(raw)) throw invalid(owned, "An email's `attachments` must be an array.");
    list = Array.from(raw);
  }
  if (!list?.length) return copy;
  return { ...copy, attachments: await Promise.all(list.map((a) => encodeOne(a, fetchImpl, options, owned))) };
}

// Every attachment of an email, encoded (in parallel).
export function encodeAttachments<P extends { attachments?: readonly Attachment[] }>(
  params: P,
  fetchImpl?: FetchLike,
  options: AttachmentOptions = {},
): Promise<Omit<P, "attachments"> & { attachments?: EncodedAttachment[] }> {
  return withOwned(ATTACHMENTS_ERR, (owned) => encodeAttachmentsInner(params, fetchImpl, options, owned));
}

export async function encodeEmailBody<P extends { attachments?: readonly Attachment[] }>(
  params: P,
  fetchImpl: FetchLike | undefined,
  options: AttachmentOptions,
  transform: <T extends object>(value: T) => T,
): Promise<{ ok: true; body: Omit<P, "attachments"> & { attachments?: EncodedAttachment[] } } | { ok: false; error: IsentError }> {
  const owned: OwnedMap = new WeakMap();
  try {
    return { ok: true, body: transform(await encodeAttachmentsInner(params, fetchImpl, options, owned)) };
  } catch (err) {
    return { ok: false, error: boundaryError(owned, err, ATTACHMENTS_ERR) };
  }
}
