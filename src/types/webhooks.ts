import type { Camelize, PaginationParams } from "./common";
import type { WebhookEventType } from "./webhook-events";

export interface WireWebhook {
  object: "webhook";
  id: string;
  url: string;
  description: string | null;
  events: WebhookEventType[];
  status: "enabled" | "disabled";
  /** Start of the current run of failed deliveries; null when healthy. */
  failing_since: string | null;
  created_at: string;
}

export interface WireWebhookWithSecret extends WireWebhook {
  /** whsec_..., shown only by create and rotate-secret. */
  signing_secret: string;
}

export interface WireWebhookDelivery {
  object: "webhook_delivery";
  id: string;
  webhook_id: string;
  /** Sent as webhook-id; the same on every retry and replay. */
  event_id: string;
  event_type: WebhookEventType;
  status: "pending" | "retrying" | "succeeded" | "failed";
  attempt: number;
  response_status: number | null;
  response_body: string | null;
  duration_ms: number | null;
  next_attempt_at: string | null;
  last_attempt_at: string | null;
  created_at: string;
  /** The event exactly as delivered: `{ type, created_at, data }` (snake_case, not converted). */
  payload: Record<string, unknown>;
}

export interface WireCreateWebhookBody {
  url: string;
  events: WebhookEventType[];
  description?: string;
}

export interface WireUpdateWebhookBody {
  url?: string;
  events?: WebhookEventType[];
  description?: string | null;
  status?: "enabled" | "disabled";
}

export interface WireTestWebhookBody {
  event?: string;
}

export interface Webhook extends Camelize<WireWebhook> {}
/** A webhook endpoint with its signing secret. */
export interface WebhookWithSecret extends Camelize<WireWebhookWithSecret> {}
export interface WebhookDelivery extends Camelize<WireWebhookDelivery> {}

export interface CreateWebhookParams {
  /** https (http only to localhost in development). */
  url: string;
  /** At least one. */
  events: WebhookEventType[];
  /** Up to 200 characters. */
  description?: string;
}

export interface UpdateWebhookParams {
  url?: string;
  events?: WebhookEventType[];
  /** Up to 200 characters; null clears it. */
  description?: string | null;
  /** enabled also clears failingSince. */
  status?: "enabled" | "disabled";
}

export interface TestWebhookParams {
  /** Event type to synthesize. Defaults to the endpoint's first subscribed event. */
  event?: WebhookEventType | (string & {});
}

export interface ListWebhookDeliveriesParams extends PaginationParams {}
