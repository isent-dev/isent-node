import { encodePath } from "../core/http";
import { Resource } from "../core/resource";
import type { DeletedObject, List, RequestOptions, Result } from "../types/common";
import type { CreateDomainParams, Domain, UpdateDomainParams } from "../types/domains";

export class Domains<TThrow extends boolean = false> extends Resource<TThrow> {
  /** Every domain, oldest first (without DNS records). `GET /domains` */
  list(options?: RequestOptions): Result<List<Domain>, TThrow> {
    return this.request({ method: "GET", path: "/domains" }, options);
  }

  /** Add a domain; the response lists the DNS records to publish. `POST /domains` */
  create(params: CreateDomainParams, options?: RequestOptions): Result<Domain, TThrow> {
    return this.request({ method: "POST", path: "/domains", body: params }, options);
  }

  /** A domain with its DNS records and their status. `GET /domains/:id` */
  get(id: string, options?: RequestOptions): Result<Domain, TThrow> {
    return this.request({ method: "GET", path: `/domains/${encodePath(id)}` }, options);
  }

  /** Check every DNS record now. `POST /domains/:id/verify` */
  verify(id: string, options?: RequestOptions): Result<Domain, TThrow> {
    return this.request({ method: "POST", path: `/domains/${encodePath(id)}/verify` }, options);
  }

  /** `PATCH /domains/:id` */
  update(id: string, params: UpdateDomainParams, options?: RequestOptions): Result<Domain, TThrow> {
    return this.request({ method: "PATCH", path: `/domains/${encodePath(id)}`, body: params }, options);
  }

  /** Also cancels its queued and scheduled emails. `DELETE /domains/:id` */
  remove(id: string, options?: RequestOptions): Result<DeletedObject<"domain">, TThrow> {
    return this.request({ method: "DELETE", path: `/domains/${encodePath(id)}` }, options);
  }
}
