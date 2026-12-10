import type { WireContact } from "./audience";
import type { Camelize } from "./common";
import type { WireDomain } from "./domains";
import type { EmailTag } from "./emails";

/** Every webhook event isent sends (17). */
export const WEBHOOK_EVENT_TYPES = [
  "email.sent",
  "email.delivered",
  "email.delivery_delayed",
  "email.bounced",
  "email.complained",
  "email.opened",
  "email.clicked",
  "email.suppressed",
  "email.received",
  "email.scheduled",
  "email.failed",
  "domain.created",
  "domain.updated",
  "domain.deleted",
  "contact.created",
  "contact.updated",
  "contact.deleted",
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

/** What every email.* event (but email.received) carries. */
export interface WireEmailEventBase {
  email_id: string;
  from: string;
  to: string[];
  subject: string;
  tags: EmailTag[];
  broadcast_id: string | null;
  /** When the email was created. */
  created_at: string;
}

/**
 * The delivery report behind an event, as the mail transport sent it (`event` in the payload). Its keys are camelCase
 * on the wire too: they are passed through from the transport's report.
 */
export interface BounceReport {
  /** e.g. Permanent, Transient. */
  bounceType?: string;
  /** e.g. General, NoEmail. */
  bounceSubType?: string;
  /** The recipients this report is about. */
  recipients?: string[];
  /** The receiving server's answer, e.g. 550 5.1.1 user unknown. */
  diagnostic?: string;
}

export interface DeliveryReport {
  smtpResponse?: string;
  recipients?: string[];
}

/** A delay report, or a soft (transient) bounce: those arrive as email.delivery_delayed, never as email.bounced. */
export interface DelayReport extends BounceReport {
  delayType?: string;
  /** When delivery stops being retried. */
  expiresAt?: string;
}

export interface ComplaintReport {
  recipients?: string[];
  feedbackType?: string;
}

export interface OpenReport {
  userAgent?: string;
  ipAddress?: string;
}

export interface ClickReport extends OpenReport {
  link?: string;
}

export interface WireInboundAttachment {
  filename: string;
  /** MIME type. */
  content_type: string;
  /** Bytes. */
  size: number;
}

export interface WireEmailReceivedData {
  /** The stored inbound email. */
  email_id: string;
  /** The inbox it was filed in, if any. */
  inbox_id: string | null;
  thread_id: string | null;
  from: string;
  to: string[];
  cc: string[];
  subject: string;
  /** The Message-ID header. */
  message_id: string | null;
  attachments: WireInboundAttachment[];
  /** When isent received it. */
  created_at: string;
}

/** Each event's `data` on the wire. */
export interface WireWebhookEventData {
  "email.sent": WireEmailEventBase;
  "email.delivered": WireEmailEventBase & { event: DeliveryReport };
  "email.delivery_delayed": WireEmailEventBase & { event: DelayReport };
  /** Always a permanent bounce; the address is suppressed. */
  "email.bounced": WireEmailEventBase & { event: BounceReport };
  "email.complained": WireEmailEventBase & { event: ComplaintReport };
  "email.opened": WireEmailEventBase & { event: OpenReport };
  "email.clicked": WireEmailEventBase & { event: ClickReport };
  /** Recipients left out because they are on the suppression list. */
  "email.suppressed": WireEmailEventBase & { recipients: string[] };
  "email.received": WireEmailReceivedData;
  "email.scheduled": WireEmailEventBase & { scheduled_at: string };
  "email.failed": WireEmailEventBase & { reason?: string; event?: { reason?: string } };
  "domain.created": WireDomain;
  "domain.updated": WireDomain;
  "domain.deleted": WireDomain;
  "contact.created": WireContact;
  "contact.updated": WireContact;
  "contact.deleted": WireContact;
}

/** One event as delivered: `{ type, created_at, data }`. */
export type WireWebhookEvent = {
  [T in WebhookEventType]: { type: T; created_at: string; data: WireWebhookEventData[T] };
}[WebhookEventType];

/** One event as `verifyWebhook` returns it (camelCase). Narrow on `type`. */
export type WebhookEvent = {
  [T in WebhookEventType]: { type: T; createdAt: string; data: Camelize<WireWebhookEventData[T]> };
}[WebhookEventType];

/** The event of one type, e.g. `WebhookEventOf<"email.bounced">`. */
export type WebhookEventOf<T extends WebhookEventType> = Extract<WebhookEvent, { type: T }>;
