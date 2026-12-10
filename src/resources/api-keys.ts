import { encodePath } from "../core/http";
import { redacted } from "../core/redact";
import { Resource } from "../core/resource";
import type { ApiKey, ApiKeyCreated, CreateApiKeyParams } from "../types/api-keys";
import type { DeletedObject, List, RequestOptions, Result } from "../types/common";

export class ApiKeys<TThrow extends boolean = false> extends Resource<TThrow> {
  /** Keys that work now (not revoked or expired), newest first. Tokens are never returned again. `GET /api-keys` */
  list(options?: RequestOptions): Result<List<ApiKey>, TThrow> {
    return this.request({ method: "GET", path: "/api-keys" }, options);
  }

  /** Create a key. `token` is in this response only: store it now (`console.log` shows it as "[redacted]"). `POST /api-keys` */
  create(params: CreateApiKeyParams, options?: RequestOptions): Result<ApiKeyCreated, TThrow> {
    return redacted(this.request<ApiKeyCreated>({ method: "POST", path: "/api-keys", body: params }, options), "token");
  }

  /** Revoke a key, and the keys created with it (`parentKeyId`). `DELETE /api-keys/:id` */
  remove(id: string, options?: RequestOptions): Result<DeletedObject<"api_key">, TThrow> {
    return this.request({ method: "DELETE", path: `/api-keys/${encodePath(id)}` }, options);
  }
}
