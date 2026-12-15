import { KEEP } from "../core/case";
import { encodePath, type HttpClient } from "../core/http";
import { Resource } from "../core/resource";
import type { List, RequestOptions, Result } from "../types/common";
import type { ListReceivedEmailsParams, ReceivedEmail, ReceivedEmailDetail } from "../types/received-emails";

export class ReceivedEmailAttachments<TThrow extends boolean = false> extends Resource<TThrow> {
  /** Download the original bytes. Treat attachment contents and filenames as untrusted. */
  download(emailId: string, attachmentId: string, options?: RequestOptions): Result<Uint8Array, TThrow> {
    const path = `/received-emails/${encodePath(emailId)}/attachments/${encodePath(attachmentId)}`;
    return this.request({ method: "GET", path, binary: true }, options);
  }
}

/** Read inbound mail with a live full-access key. */
export class ReceivedEmails<TThrow extends boolean = false> extends Resource<TThrow> {
  readonly attachments: ReceivedEmailAttachments<TThrow>;

  constructor(http: HttpClient) {
    super(http);
    this.attachments = new ReceivedEmailAttachments(http);
  }

  /** One page of retained messages, newest first. */
  list(params: ListReceivedEmailsParams = {}, options?: RequestOptions): Result<List<ReceivedEmail>, TThrow> {
    return this.request({ method: "GET", path: "/received-emails", query: params }, options);
  }

  /** Iterate through matching messages, fetching pages on demand. */
  iterate(params: ListReceivedEmailsParams = {}, options?: RequestOptions): AsyncGenerator<ReceivedEmail, void, undefined> {
    return this.paginate((after) => this.list({ ...params, after }, options), params.after);
  }

  /** Read the stored body, original header names and attachment metadata. */
  get(id: string, options?: RequestOptions): Result<ReceivedEmailDetail, TThrow> {
    return this.request({ method: "GET", path: `/received-emails/${encodePath(id)}`, keepResponse: KEEP.receivedEmailDetail }, options);
  }
}
