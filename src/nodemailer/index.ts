import { Isent, type IsentOptions } from "../client";
import { freshError, mintOwned, type OwnedDiag, type OwnedMap, readOwnedDiag } from "../core/attachments";
import { toBase64 } from "../core/base64";
import { sendEmailResult } from "../resources/emails";
import type { EmailTag, SendEmailParams, TemplateVariableValue } from "../types/emails";
import { VERSION } from "../version";

// An address as Nodemailer normalizes it.
interface NormalizedAddress {
  name?: string;
  address: string;
}

type AddressField = NormalizedAddress | NormalizedAddress[] | string | string[] | undefined;

interface NormalizedAttachment {
  filename?: string | false;
  content?: string | Uint8Array;
  // "base64" when Nodemailer read the content from a file, a URL or bytes; another Buffer encoding if you set one.
  encoding?: string;
  contentType?: string;
  cid?: string;
}

/** Options for isent that Nodemailer passes through: `sendMail({ ..., isent: { tags, scheduledAt } })`. */
export interface IsentMailOptions {
  tags?: EmailTag[];
  /** A Date, ISO 8601, or natural language such as "in 1 hour". Up to 30 days ahead. */
  scheduledAt?: string | Date;
  /** Send a published template (by id or alias) with its variables. */
  template?: { id: string; variables?: Record<string, TemplateVariableValue> };
  /** Your own Idempotency-Key, to make a retry from your side return the first response. */
  idempotencyKey?: string;
}

/** The message data after `mail.normalize` (the fields this transport reads). */
export interface NormalizedMail {
  from?: AddressField;
  to?: AddressField;
  cc?: AddressField;
  bcc?: AddressField;
  replyTo?: AddressField;
  subject?: string;
  text?: string;
  html?: string;
  attachments?: NormalizedAttachment[];
  /** Headers with one value each, including List-*, References and In-Reply-To. */
  normalizedHeaders?: Record<string, string>;
  envelope?: { from?: string | false; to?: string[] };
  isent?: IsentMailOptions;
}

/** The message Nodemailer hands a transport (the parts this transport uses). */
export interface MailMessageLike {
  data: { isent?: IsentMailOptions };
  normalize(callback: (error: Error | null, data?: NormalizedMail) => void): void;
}

/** What `sendMail` resolves to. `messageId` and `id` are the isent email id. */
export interface IsentSentMessageInfo {
  id: string;
  messageId: string;
  envelope: { from: string | false; to: string[] };
  accepted: string[];
  rejected: string[];
  response: string;
}

export interface IsentTransportOptions extends IsentOptions<false> {
  /** An `is_live_` or `is_test_` key. Default: the ISENT_API_KEY environment variable. */
  apiKey?: string;
  /** An existing client to send with (its options are used; `apiKey` and the others are ignored). */
  client?: Isent<boolean>;
}

/** A Nodemailer transport (`nodemailer.createTransport(transport)`). */
export interface IsentTransport {
  name: "isent";
  version: string;
  send(mail: MailMessageLike, callback: (error: Error | null, info?: IsentSentMessageInfo) => void): void;
}

const SIMPLE_NAME = /^[\p{L}\p{N} .'_-]*$/u;
const RESERVED_HEADERS = new Set(
  "from sender to cc bcc reply-to subject date message-id content-type content-transfer-encoding mime-version return-path dkim-signature".split(
    " ",
  ),
);
const isReserved = (name: string): boolean => {
  const k = name.toLowerCase();
  return RESERVED_HEADERS.has(k) || k.startsWith("resent-") || k.startsWith("x-ses-");
};

function formatAddress(value: NormalizedAddress | string): string {
  if (typeof value === "string") return value;
  const name = value.name?.trim();
  if (!name) return value.address;
  const display = SIMPLE_NAME.test(name) ? name : `"${name.replace(/["\\]/g, "\\$&")}"`;
  return `${display} <${value.address}>`;
}

function addresses(field: AddressField): string[] | undefined {
  if (field === undefined || field === null) return undefined;
  const list = (Array.isArray(field) ? field : [field]).map(formatAddress).filter(Boolean);
  return list.length ? list : undefined;
}

const READ_ERR = "Nodemailer could not read the message or its attachments.";
const SEND_ERR = "Could not send the message.";

async function attachmentContent(attachment: NormalizedAttachment, index: number, owned: OwnedMap): Promise<string> {
  const { content, encoding } = attachment;
  const label = `Attachment ${index + 1}`;
  if (content === undefined) throw mintOwned(owned, "invalid_attachment", `${label} has no content.`);
  if (typeof content !== "string") return toBase64(content);
  if (!encoding) return toBase64(new TextEncoder().encode(content));
  if (encoding.toLowerCase() === "base64") return content;
  const buffer = (globalThis as { Buffer?: { from(value: string, encoding: string): { toString(encoding: string): string } } }).Buffer;
  if (!buffer) throw mintOwned(owned, "invalid_attachment", `${label} uses an encoding that requires Node.js.`);
  try {
    return buffer.from(content, encoding).toString("base64");
  } catch {
    throw mintOwned(owned, "invalid_attachment", `${label} could not be encoded.`);
  }
}

const cloneExtra = (extra: IsentMailOptions, params: SendEmailParams): void => {
  if (extra.tags != null) {
    if (!Array.isArray(extra.tags)) throw 0;
    params.tags = Array.from(extra.tags, ({ name, value }) => {
      if (typeof name !== "string" || typeof value !== "string") throw 0;
      return { name, value };
    });
  }
  if (extra.scheduledAt !== undefined) {
    const s = extra.scheduledAt;
    if (s instanceof Date) params.scheduledAt = new Date(s.getTime());
    else if (typeof s === "string") params.scheduledAt = s;
    else throw 0;
  }
  if (extra.template != null) {
    const { id, variables } = extra.template;
    if (typeof id !== "string") throw 0;
    if (variables === undefined) params.template = { id };
    else {
      const c = JSON.parse(JSON.stringify(variables));
      if (!c || typeof c !== "object" || Array.isArray(c)) throw 0;
      params.template = { id, variables: c as Record<string, TemplateVariableValue> };
    }
  }
};

async function convertMail(
  mail: NormalizedMail,
  source?: { isent?: IsentMailOptions },
): Promise<{ ok: true; params: SendEmailParams; idempotencyKey?: string } | { ok: false; diag: OwnedDiag }> {
  const owned: OwnedMap = new WeakMap();
  try {
    const to = addresses(mail.to);
    if (!to) throw mintOwned(owned, "validation_error", "The message has no `to` recipient.");
    const params: SendEmailParams = { to };
    const from = addresses(mail.from)?.[0];
    if (from) params.from = from;
    for (const key of ["cc", "bcc", "replyTo"] as const) {
      const list = addresses(mail[key]);
      if (list) params[key] = list;
    }
    if (mail.subject !== undefined) params.subject = mail.subject;
    for (const k of ["text", "html"] as const) if (typeof mail[k] === "string") params[k] = mail[k];
    const headers = Object.entries(mail.normalizedHeaders ?? {}).filter(
      ([name, value]) => typeof value === "string" && value !== "" && !isReserved(name),
    );
    if (headers.length) params.headers = Object.fromEntries(headers);
    if (mail.attachments != null) {
      if (!Array.isArray(mail.attachments)) throw 0;
      const list = Array.from(mail.attachments);
      if (list.length) {
        params.attachments = await Promise.all(
          list.map(async (a, index) => {
            if (!a || typeof a !== "object") throw 0;
            const { filename: fn, contentType: ct, cid } = a;
            if (
              (fn !== undefined && fn !== false && typeof fn !== "string") ||
              (ct !== undefined && typeof ct !== "string") ||
              (cid !== undefined && typeof cid !== "string")
            )
              throw 0;
            const content = await attachmentContent(a, index, owned);
            const filename = fn || `attachment-${index + 1}`;
            return { filename, content, ...(ct && { contentType: ct }), ...(cid !== undefined && { contentId: cid }) };
          }),
        );
      }
    }
    const extra = source ? source.isent : mail.isent;
    if (extra) cloneExtra(extra, params);
    const idempotencyKey = source ? extra?.idempotencyKey : undefined;
    return { ok: true, params, idempotencyKey };
  } catch (err) {
    return { ok: false, diag: readOwnedDiag(owned, err, READ_ERR) };
  }
}

/** A normalized Nodemailer message as `emails.send` params. */
export async function toSendEmailParams(mail: NormalizedMail): Promise<SendEmailParams> {
  const converted = await convertMail(mail);
  if (!converted.ok) throw freshError(converted.diag);
  return converted.params;
}

/** A Nodemailer transport that sends via `emails.send` and resolves `{ id, messageId, accepted, ... }`. */
export function isentTransport(options: IsentTransportOptions = {}): IsentTransport {
  const { apiKey, client, ...clientOptions } = options;
  let isent = client;
  const fail = (message: string, name: OwnedDiag["name"] = "unknown_error") => freshError({ name, message });
  return {
    name: "isent",
    version: VERSION,
    send(mail, callback) {
      let settled = false;
      const done = (error: Error | null, info?: IsentSentMessageInfo): void => {
        if (settled) return;
        settled = true;
        callback(error, info);
      };
      try {
        mail.normalize((normalizeError, data) => {
          if (normalizeError || !data) return done(fail(READ_ERR, "invalid_attachment"));
          (async (): Promise<void> => {
            const converted = await convertMail(data, mail.data);
            if (!converted.ok) return done(freshError(converted.diag));
            isent ??= new Isent(apiKey, { ...clientOptions, throwOnError: false });
            const reqOpts = converted.idempotencyKey ? { idempotencyKey: converted.idempotencyKey } : undefined;
            const trustedRes = await sendEmailResult(isent.emails, converted.params, reqOpts);
            const { data: sent, error } = trustedRes ?? (await isent.emails.send(converted.params, reqOpts));
            if (error) {
              if (!trustedRes) return done(fail(SEND_ERR));
              const hide = error.statusCode === null && (error.name === "network_error" || error.name === "unknown_error");
              return done(freshError({ name: error.name, message: hide ? SEND_ERR : error.message, statusCode: error.statusCode }));
            }
            if (!sent) return done(fail("The API answered without an email id."));
            const to = data.envelope?.to ?? [];
            done(null, {
              id: sent.id,
              messageId: sent.id,
              envelope: { from: data.envelope?.from ?? false, to },
              accepted: to,
              rejected: [],
              response: `isent: accepted ${sent.id}`,
            });
          })().catch(() => done(fail(SEND_ERR)));
        });
      } catch {
        done(fail(READ_ERR, "invalid_attachment"));
      }
    },
  };
}
