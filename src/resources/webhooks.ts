import { inList, KEEP } from "../core/case";
import { encodePath } from "../core/http";
import { redacted } from "../core/redact";
import { Resource } from "../core/resource";
import type { DeletedObject, List, RequestOptions, Result } from "../types/common";
import type { WebhookEvent } from "../types/webhook-events";
import type {
  CreateWebhookParams,
  ListWebhookDeliveriesParams,
  TestWebhookParams,
  UpdateWebhookParams,
  Webhook,
  WebhookDelivery,
  WebhookWithSecret,
} from "../types/webhooks";
import { type VerifyWebhookParams, verifyWebhook } from "../webhooks/verify";

const LIST = inList(KEEP.webhookDelivery);

export class WebhookDeliveries<TThrow extends boolean = false> extends Resource<TThrow> {
  /** One page of an endpoint's deliveries, newest first. `GET /webhooks/:id/deliveries` */
  list(webhookId: string, params: ListWebhookDeliveriesParams = {}, options?: RequestOptions): Result<List<WebhookDelivery>, TThrow> {
    return this.request(
      { method: "GET", path: `/webhooks/${encodePath(webhookId)}/deliveries`, query: params, keepResponse: LIST },
      options,
    );
  }

  /** Every delivery of an endpoint, fetching pages as you go. */
  iterate(
    webhookId: string,
    params: ListWebhookDeliveriesParams = {},
    options?: RequestOptions,
  ): AsyncGenerator<WebhookDelivery, void, undefined> {
    const path = `/webhooks/${encodePath(webhookId)}/deliveries`;
    return this.paginate(
      (after) =>
        this.http.request<List<WebhookDelivery>>({ method: "GET", path, query: { ...params, after }, keepResponse: LIST }, options),
      params.after,
    );
  }

  /** Send the same event again (same webhook-id) as a new delivery, tried once right away. `POST .../replay` */
  replay(webhookId: string, deliveryId: string, options?: RequestOptions): Result<WebhookDelivery, TThrow> {
    return this.request(
      {
        method: "POST",
        path: `/webhooks/${encodePath(webhookId)}/deliveries/${encodePath(deliveryId)}/replay`,
        keepResponse: KEEP.webhookDelivery,
      },
      options,
    );
  }
}

export class Webhooks<TThrow extends boolean = false> extends Resource<TThrow> {
  readonly deliveries: WebhookDeliveries<TThrow> = new WebhookDeliveries<TThrow>(this.http);

  /** Every endpoint, oldest first. `GET /webhooks` */
  list(options?: RequestOptions): Result<List<Webhook>, TThrow> {
    return this.request({ method: "GET", path: "/webhooks" }, options);
  }

  /** Create an endpoint; the response carries the signing secret, shown only here (as "[redacted]" in `console.log`). `POST /webhooks` */
  create(params: CreateWebhookParams, options?: RequestOptions): Result<WebhookWithSecret, TThrow> {
    return redacted(this.request<WebhookWithSecret>({ method: "POST", path: "/webhooks", body: params }, options), "signingSecret");
  }

  /** `GET /webhooks/:id` (without the secret). */
  get(id: string, options?: RequestOptions): Result<Webhook, TThrow> {
    return this.request({ method: "GET", path: `/webhooks/${encodePath(id)}` }, options);
  }

  /** `PATCH /webhooks/:id` */
  update(id: string, params: UpdateWebhookParams, options?: RequestOptions): Result<Webhook, TThrow> {
    return this.request({ method: "PATCH", path: `/webhooks/${encodePath(id)}`, body: params }, options);
  }

  /** `DELETE /webhooks/:id` */
  remove(id: string, options?: RequestOptions): Result<DeletedObject<"webhook">, TThrow> {
    return this.request({ method: "DELETE", path: `/webhooks/${encodePath(id)}` }, options);
  }

  /** A new signing secret; the old one stops working at once. `POST /webhooks/:id/rotate-secret` */
  rotateSecret(id: string, options?: RequestOptions): Result<WebhookWithSecret, TThrow> {
    return redacted(
      this.request<WebhookWithSecret>({ method: "POST", path: `/webhooks/${encodePath(id)}/rotate-secret` }, options),
      "signingSecret",
    );
  }

  /** Send one signed sample event right away without retries or affecting endpoint failure status. `POST /webhooks/:id/test` */
  test(id: string, params: TestWebhookParams = {}, options?: RequestOptions): Result<WebhookDelivery, TThrow> {
    return this.request(
      { method: "POST", path: `/webhooks/${encodePath(id)}/test`, body: params, keepResponse: KEEP.webhookDelivery },
      options,
    );
  }

  /** Verify a webhook request and return its event; the same as `verifyWebhook` from `isent/webhooks`. */
  verify(params: VerifyWebhookParams): Promise<WebhookEvent> {
    return verifyWebhook(params);
  }
}
