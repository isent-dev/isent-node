import { inList, KEEP } from "../core/case";
import { encodePath } from "../core/http";
import { Resource } from "../core/resource";
import type {
  AddSegmentContactsParams,
  CreateSegmentParams,
  Segment,
  SegmentContactRemoved,
  SegmentContactsAdded,
  UpdateSegmentParams,
} from "../types/audience";
import type { DeletedObject, List, RequestOptions, Result } from "../types/common";

export class SegmentContacts<TThrow extends boolean = false> extends Resource<TThrow> {
  /** Add contacts by id or email; unknown ones are skipped. `POST /segments/:id/contacts` */
  add(segmentId: string, params: AddSegmentContactsParams, options?: RequestOptions): Result<SegmentContactsAdded, TThrow> {
    return this.request({ method: "POST", path: `/segments/${encodePath(segmentId)}/contacts`, body: params }, options);
  }

  /** `DELETE /segments/:id/contacts/:contactId` */
  remove(segmentId: string, contactId: string, options?: RequestOptions): Result<SegmentContactRemoved, TThrow> {
    return this.request({ method: "DELETE", path: `/segments/${encodePath(segmentId)}/contacts/${encodePath(contactId)}` }, options);
  }
}

export class Segments<TThrow extends boolean = false> extends Resource<TThrow> {
  readonly contacts: SegmentContacts<TThrow> = new SegmentContacts<TThrow>(this.http);

  /** Every segment, oldest first. `GET /segments` */
  list(options?: RequestOptions): Result<List<Segment>, TThrow> {
    return this.request({ method: "GET", path: "/segments", keepResponse: inList(KEEP.segment) }, options);
  }

  /** `POST /segments` */
  create(params: CreateSegmentParams, options?: RequestOptions): Result<Segment, TThrow> {
    return this.request({ method: "POST", path: "/segments", body: params, keepBody: KEEP.segment, keepResponse: KEEP.segment }, options);
  }

  /** `GET /segments/:id` */
  get(id: string, options?: RequestOptions): Result<Segment, TThrow> {
    return this.request({ method: "GET", path: `/segments/${encodePath(id)}`, keepResponse: KEEP.segment }, options);
  }

  /** `PATCH /segments/:id` */
  update(id: string, params: UpdateSegmentParams, options?: RequestOptions): Result<Segment, TThrow> {
    return this.request(
      {
        method: "PATCH",
        path: `/segments/${encodePath(id)}`,
        body: params,
        keepBody: KEEP.segment,
        keepResponse: KEEP.segment,
      },
      options,
    );
  }

  /** Contacts stay; only the segment goes. `DELETE /segments/:id` */
  remove(id: string, options?: RequestOptions): Result<DeletedObject<"segment">, TThrow> {
    return this.request({ method: "DELETE", path: `/segments/${encodePath(id)}` }, options);
  }
}
