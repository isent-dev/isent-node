import { encodePath } from "../core/http";
import { Resource } from "../core/resource";
import type { DeletedObject, List, RequestOptions, Result } from "../types/common";
import type {
  Broadcast,
  CreateBroadcastParams,
  ListBroadcastsParams,
  SendBroadcastParams,
  UpdateBroadcastParams,
} from "../types/marketing";

export class Broadcasts<TThrow extends boolean = false> extends Resource<TThrow> {
  /** One page of broadcasts, newest first. `GET /broadcasts` */
  list(params: ListBroadcastsParams = {}, options?: RequestOptions): Result<List<Broadcast>, TThrow> {
    return this.request({ method: "GET", path: "/broadcasts", query: params }, options);
  }

  /** Every broadcast, fetching pages as you go. */
  iterate(params: ListBroadcastsParams = {}, options?: RequestOptions): AsyncGenerator<Broadcast, void, undefined> {
    return this.paginate(
      (after) => this.http.request<List<Broadcast>>({ method: "GET", path: "/broadcasts", query: { ...params, after } }, options),
      params.after,
    );
  }

  /** Create a draft. `POST /broadcasts` */
  create(params: CreateBroadcastParams, options?: RequestOptions): Result<Broadcast, TThrow> {
    return this.request({ method: "POST", path: "/broadcasts", body: params }, options);
  }

  /** `GET /broadcasts/:id` */
  get(id: string, options?: RequestOptions): Result<Broadcast, TThrow> {
    return this.request({ method: "GET", path: `/broadcasts/${encodePath(id)}` }, options);
  }

  /** Drafts only. `PATCH /broadcasts/:id` */
  update(id: string, params: UpdateBroadcastParams, options?: RequestOptions): Result<Broadcast, TThrow> {
    return this.request({ method: "PATCH", path: `/broadcasts/${encodePath(id)}`, body: params }, options);
  }

  /** Send a draft now, or at `scheduledAt`. `POST /broadcasts/:id/send` */
  send(id: string, params: SendBroadcastParams = {}, options?: RequestOptions): Result<Broadcast, TThrow> {
    return this.request({ method: "POST", path: `/broadcasts/${encodePath(id)}/send`, body: params }, options);
  }

  /** Cancel a scheduled, held or sending broadcast. `POST /broadcasts/:id/cancel` */
  cancel(id: string, options?: RequestOptions): Result<Broadcast, TThrow> {
    return this.request({ method: "POST", path: `/broadcasts/${encodePath(id)}/cancel` }, options);
  }

  /** Draft or canceled broadcasts only. `DELETE /broadcasts/:id` */
  remove(id: string, options?: RequestOptions): Result<DeletedObject<"broadcast">, TThrow> {
    return this.request({ method: "DELETE", path: `/broadcasts/${encodePath(id)}` }, options);
  }
}
