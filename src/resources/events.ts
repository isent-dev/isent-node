import { KEEP } from "../core/case";
import { Resource } from "../core/resource";
import type { RequestOptions, Result } from "../types/common";
import type { EventAccepted, SendEventParams } from "../types/marketing";

export class Events<TThrow extends boolean = false> extends Resource<TThrow> {
  /** Start every active automation triggered by this event (202). Idempotent: an Idempotency-Key is sent for you. `POST /events` */
  send(params: SendEventParams, options?: RequestOptions): Result<EventAccepted, TThrow> {
    return this.request({ method: "POST", path: "/events", body: params, idempotent: true, keepBody: KEEP.event }, options);
  }
}
