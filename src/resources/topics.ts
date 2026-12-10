import { encodePath } from "../core/http";
import { Resource } from "../core/resource";
import type { CreateTopicParams, Topic, UpdateTopicParams } from "../types/audience";
import type { DeletedObject, List, RequestOptions, Result } from "../types/common";

export class Topics<TThrow extends boolean = false> extends Resource<TThrow> {
  /** Every topic, oldest first. `GET /topics` */
  list(options?: RequestOptions): Result<List<Topic>, TThrow> {
    return this.request({ method: "GET", path: "/topics" }, options);
  }

  /** `POST /topics` */
  create(params: CreateTopicParams, options?: RequestOptions): Result<Topic, TThrow> {
    return this.request({ method: "POST", path: "/topics", body: params }, options);
  }

  /** `GET /topics/:id` */
  get(id: string, options?: RequestOptions): Result<Topic, TThrow> {
    return this.request({ method: "GET", path: `/topics/${encodePath(id)}` }, options);
  }

  /** `PATCH /topics/:id` */
  update(id: string, params: UpdateTopicParams, options?: RequestOptions): Result<Topic, TThrow> {
    return this.request({ method: "PATCH", path: `/topics/${encodePath(id)}`, body: params }, options);
  }

  /** `DELETE /topics/:id` */
  remove(id: string, options?: RequestOptions): Result<DeletedObject<"topic">, TThrow> {
    return this.request({ method: "DELETE", path: `/topics/${encodePath(id)}` }, options);
  }
}
