import { inList, KEEP } from "../core/case";
import { encodePath } from "../core/http";
import { Resource } from "../core/resource";
import type {
  Contact,
  ContactTopic,
  CreateContactParams,
  ListContactsParams,
  TopicSubscription,
  UpdateContactParams,
} from "../types/audience";
import type { DeletedObject, List, RequestOptions, Result } from "../types/common";

export class ContactTopics<TThrow extends boolean = false> extends Resource<TThrow> {
  /** The contact's subscription to every topic. `GET /contacts/:id/topics` */
  list(idOrEmail: string, options?: RequestOptions): Result<List<ContactTopic>, TThrow> {
    return this.request({ method: "GET", path: `/contacts/${encodePath(idOrEmail)}/topics` }, options);
  }

  /** Subscribe or unsubscribe; answers the subscriptions after the change. `PATCH /contacts/:id/topics` */
  update(idOrEmail: string, topics: TopicSubscription[], options?: RequestOptions): Result<List<ContactTopic>, TThrow> {
    return this.request({ method: "PATCH", path: `/contacts/${encodePath(idOrEmail)}/topics`, body: topics }, options);
  }
}

const LIST = inList(KEEP.contact);

export class Contacts<TThrow extends boolean = false> extends Resource<TThrow> {
  readonly topics: ContactTopics<TThrow> = new ContactTopics<TThrow>(this.http);

  /** One page of contacts, newest first. `GET /contacts` */
  list(params: ListContactsParams = {}, options?: RequestOptions): Result<List<Contact>, TThrow> {
    return this.request({ method: "GET", path: "/contacts", query: params, keepResponse: LIST }, options);
  }

  /** Every matching contact, fetching pages as you go. */
  iterate(params: ListContactsParams = {}, options?: RequestOptions): AsyncGenerator<Contact, void, undefined> {
    return this.paginate(
      (after) =>
        this.http.request<List<Contact>>({ method: "GET", path: "/contacts", query: { ...params, after }, keepResponse: LIST }, options),
      params.after,
    );
  }

  /** `POST /contacts` */
  create(params: CreateContactParams, options?: RequestOptions): Result<Contact, TThrow> {
    return this.request({ method: "POST", path: "/contacts", body: params, keepBody: KEEP.contact, keepResponse: KEEP.contact }, options);
  }

  /** By id or email address. `GET /contacts/:id` */
  get(idOrEmail: string, options?: RequestOptions): Result<Contact, TThrow> {
    return this.request({ method: "GET", path: `/contacts/${encodePath(idOrEmail)}`, keepResponse: KEEP.contact }, options);
  }

  /** Properties are merged. `PATCH /contacts/:id` */
  update(idOrEmail: string, params: UpdateContactParams, options?: RequestOptions): Result<Contact, TThrow> {
    return this.request(
      {
        method: "PATCH",
        path: `/contacts/${encodePath(idOrEmail)}`,
        body: params,
        keepBody: KEEP.contact,
        keepResponse: KEEP.contact,
      },
      options,
    );
  }

  /** `DELETE /contacts/:id` */
  remove(idOrEmail: string, options?: RequestOptions): Result<DeletedObject<"contact">, TThrow> {
    return this.request({ method: "DELETE", path: `/contacts/${encodePath(idOrEmail)}` }, options);
  }
}
