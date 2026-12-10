/**
 * `isent/webhooks`: verify webhook requests without the API client.
 *
 *   import { verifyWebhook } from "@isent/isent/webhooks";
 */

export type {
  BounceReport,
  ClickReport,
  ComplaintReport,
  DelayReport,
  DeliveryReport,
  OpenReport,
  WebhookEvent,
  WebhookEventOf,
  WebhookEventType,
  WireWebhookEvent,
  WireWebhookEventData,
} from "../types/webhook-events";
export { WEBHOOK_EVENT_TYPES } from "../types/webhook-events";
export type { SignWebhookParams, VerifyWebhookParams, WebhookHeaders, WebhookVerificationReason } from "./verify";
export { signWebhook, verifyWebhook, WebhookVerificationError } from "./verify";
