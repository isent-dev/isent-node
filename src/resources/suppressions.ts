import { encodePath } from "../core/http";
import { Resource } from "../core/resource";
import type { CreateSuppressionParams, DeletedSuppression, ListSuppressionsParams, Suppression } from "../types/audience";
import type { List, RequestOptions, Result } from "../types/common";

export class Suppressions<TThrow extends boolean = false> extends Resource<TThrow> {
  /** One page of suppressed addresses, newest first. `GET /suppressions` */
  list(params: ListSuppressionsParams = {}, options?: RequestOptions): Result<List<Suppression>, TThrow> {
    return this.request({ method: "GET", path: "/suppressions", query: params }, options);
  }

  /** Every matching suppression, fetching pages as you go. */
  iterate(params: ListSuppressionsParams = {}, options?: RequestOptions): AsyncGenerator<Suppression, void, undefined> {
    return this.paginate(
      (after) => this.http.request<List<Suppression>>({ method: "GET", path: "/suppressions", query: { ...params, after } }, options),
      params.after,
    );
  }

  /** Suppress an address: 201 when new, 200 with the existing entry when already listed. `POST /suppressions` */
  create(params: CreateSuppressionParams, options?: RequestOptions): Result<Suppression, TThrow> {
    return this.request({ method: "POST", path: "/suppressions", body: params }, options);
  }

  /** By address or id; isent can send to it again. Not for complaints (409). `DELETE /suppressions/:email` */
  remove(emailOrId: string, options?: RequestOptions): Result<DeletedSuppression, TThrow> {
    return this.request({ method: "DELETE", path: `/suppressions/${encodePath(emailOrId)}` }, options);
  }
}
