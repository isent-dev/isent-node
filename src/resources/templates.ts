import { encodePath } from "../core/http";
import { Resource } from "../core/resource";
import type { DeletedObject, List, RequestOptions, Result } from "../types/common";
import type { CreateTemplateParams, Template, UpdateTemplateParams } from "../types/marketing";

export class Templates<TThrow extends boolean = false> extends Resource<TThrow> {
  /** Every template, last updated first. `GET /templates` */
  list(options?: RequestOptions): Result<List<Template>, TThrow> {
    return this.request({ method: "GET", path: "/templates" }, options);
  }

  /** Create a draft; publish it to use it. `POST /templates` */
  create(params: CreateTemplateParams, options?: RequestOptions): Result<Template, TThrow> {
    return this.request({ method: "POST", path: "/templates", body: params }, options);
  }

  /** By id or alias. `GET /templates/:id` */
  get(idOrAlias: string, options?: RequestOptions): Result<Template, TThrow> {
    return this.request({ method: "GET", path: `/templates/${encodePath(idOrAlias)}` }, options);
  }

  /** Changes the draft; the published version stays until you publish. `PATCH /templates/:id` */
  update(idOrAlias: string, params: UpdateTemplateParams, options?: RequestOptions): Result<Template, TThrow> {
    return this.request({ method: "PATCH", path: `/templates/${encodePath(idOrAlias)}`, body: params }, options);
  }

  /** Snapshot the draft as the new version that sends use. `POST /templates/:id/publish` */
  publish(idOrAlias: string, options?: RequestOptions): Result<Template, TThrow> {
    return this.request({ method: "POST", path: `/templates/${encodePath(idOrAlias)}/publish` }, options);
  }

  /** `DELETE /templates/:id` */
  remove(idOrAlias: string, options?: RequestOptions): Result<DeletedObject<"template">, TThrow> {
    return this.request({ method: "DELETE", path: `/templates/${encodePath(idOrAlias)}` }, options);
  }
}
