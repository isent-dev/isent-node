import type { Camelize, PaginationParams } from "./common";

/* Wire shapes (snake_case), as the API sends and accepts them. */

export type EmailStatus =
  | "queued"
  | "scheduled"
  | "sent"
  | "delivered"
  | "delivery_delayed"
  | "opened"
  | "clicked"
  | "bounced"
  | "complained"
  | "suppressed"
  | "failed"
  | "canceled";

export type EmailEventType =
  | "scheduled"
  | "sent"
  | "delivered"
  | "delivery_delayed"
  | "opened"
  | "clicked"
  | "bounced"
  | "complained"
  | "suppressed"
  | "failed"
  | "received"
  | "canceled";

export interface EmailTag {
  name: string;
  value: string;
}

/** An attachment's metadata (the content is not returned). The API names the MIME type `contentType` here. */
export interface WireEmailAttachmentMeta {
  filename: string;
  contentType: string;
  content_id?: string;
  /** Bytes. */
  size: number;
}

export interface EmailAttachmentMeta extends Camelize<WireEmailAttachmentMeta> {}

export interface WireEmail {
  object: "email";
  id: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  reply_to: string[];
  subject: string;
  tags: EmailTag[];
  attachments: WireEmailAttachmentMeta[];
  status: EmailStatus;
  /** The latest delivery event; the same as status. */
  last_event: EmailStatus;
  broadcast_id: string | null;
  template_id: string | null;
  created_at: string;
  scheduled_at: string | null;
  sent_at: string | null;
  /** Why the email failed or was not sent. */
  error: string | null;
}

export interface WireEmailEvent {
  type: EmailEventType;
  occurred_at: string;
  /** Event details: bounce type and diagnostic, clicked link, user agent ... (keys as the mail transport reports them). */
  data: Record<string, unknown>;
}

export interface WireEmailDetail extends WireEmail {
  html: string | null;
  text: string | null;
  /** Delivery events, oldest first. */
  events: WireEmailEvent[];
}

export interface WireSendEmailResponse {
  id: string;
}

export interface WireSendBatchResponse {
  /** One id per email, in request order. */
  data: { id: string }[];
}

export type TemplateVariableValue = string | number | boolean | null;

export interface WireSendEmailBody {
  from?: string;
  /** Recipients are always sent as arrays, also for one address. */
  to: string[];
  cc?: string[];
  bcc?: string[];
  reply_to?: string[];
  subject?: string;
  html?: string;
  text?: string;
  tags?: EmailTag[];
  headers?: Record<string, string>;
  attachments?: { filename: string; content: string; content_type?: string; content_id?: string }[];
  scheduled_at?: string;
  template?: { id: string; variables?: Record<string, TemplateVariableValue> };
}

export interface WireUpdateEmailBody {
  scheduled_at: string;
}

/* SDK shapes (camelCase). */

/** An email, without its content (lists, reschedule and cancel). */
export interface Email extends Camelize<WireEmail> {}
export interface EmailEvent extends Camelize<WireEmailEvent> {}
/** An email with its content and delivery events. */
export interface EmailDetail extends Camelize<WireEmailDetail> {}
export interface SendEmailResponse extends Camelize<WireSendEmailResponse> {}
export interface SendBatchResponse extends Camelize<WireSendBatchResponse> {}

/** Attachment content: base64 text, or bytes the SDK encodes for you (a Node Buffer is a Uint8Array). */
export type AttachmentContent = string | Uint8Array | ArrayBuffer | Blob;

interface AttachmentFields {
  /**
   * 1 to 255 characters. Its extension sets the MIME type when `contentType` is left out. Defaults to the last segment
   * of `path` or `url`, or a File's name; required otherwise.
   */
  filename?: string;
  /** MIME type, e.g. application/pdf. Defaults to a Blob's type or the fetched URL's content-type. */
  contentType?: string;
  /** Bare Content-ID, unique within the email. Use "logo" for an HTML reference to "cid:logo". */
  contentId?: string;
}

/** The file's content: a string is sent as is and must be base64; bytes and Blobs are encoded for you. */
export interface ContentAttachment extends AttachmentFields {
  content: AttachmentContent;
  path?: never;
  url?: never;
}

/** A file read from disk when you send (Node.js, Bun and Deno only). */
export interface PathAttachment extends AttachmentFields {
  path: string;
  content?: never;
  url?: never;
}

/**
 * A file the SDK downloads when you send (with the client's fetch). Use `attachmentFromUrl(url)` when the object may
 * pass through `console.log`, `util.inspect`, `Deno.inspect` or `JSON.stringify` loggers: caller-owned plain object
 * literals (`{ url }`) and serialized wire JSON retain their literal fields.
 */
export interface UrlAttachment extends AttachmentFields {
  url: string | URL;
  content?: never;
  path?: never;
}

/** An attachment: give exactly one of `content`, `path` and `url`. */
export type Attachment = ContentAttachment | PathAttachment | UrlAttachment;

export interface SendEmailParams {
  /** "Name <address@your-domain>". The domain must be verified. */
  from?: string;
  /** Up to 50 addresses. One address is sent as a list of one (so are `cc`, `bcc` and `replyTo`). */
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  replyTo?: string | string[];
  /** Up to 998 characters. */
  subject?: string;
  html?: string;
  text?: string;
  /** Up to 50. */
  tags?: EmailTag[];
  /** Extra MIME headers, sent as given. */
  headers?: Record<string, string>;
  /** At most 3 MB in total. Not allowed in batches. */
  attachments?: Attachment[];
  /** A Date, ISO 8601, or natural language such as "in 1 hour". Up to 30 days ahead. Not allowed in batches. */
  scheduledAt?: string | Date;
  /** Send a published template (by id or alias) with its variables. */
  template?: { id: string; variables?: Record<string, TemplateVariableValue> };
}

/** One email in a batch: no attachments and no scheduling (the API refuses both in a batch). */
export type BatchEmailParams = Omit<SendEmailParams, "attachments" | "scheduledAt"> & { attachments?: never; scheduledAt?: never };

export interface UpdateEmailParams {
  /** The new time: a Date, ISO 8601, or "in 1 hour". */
  scheduledAt: string | Date;
}

export interface ListEmailsParams extends PaginationParams {}

export type SandboxEventType = "email.delivered" | "email.bounced" | "email.complained" | "email.received";

export interface SimulateEmailParams {
  from: string;
  to: string | string[];
  subject: string;
  event: SandboxEventType;
  html?: string;
  text?: string;
  variables?: Record<string, string>;
}

export interface WireSandboxEmail {
  id: string;
  preview: { subject: string; html: string | null; text: string | null };
  event: { type: SandboxEventType; created_at: string; data: Record<string, unknown> };
}

export interface SandboxEmail extends Camelize<WireSandboxEmail> {}
