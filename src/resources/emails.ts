import { encodeEmailBody } from "../core/attachments";
import { inArray, KEEP } from "../core/case";
import { IsentError } from "../core/errors";
import type { HttpClient } from "../core/http";
import { encodePath } from "../core/http";
import { Resource } from "../core/resource";
import type { IsentResponse, List, RequestOptions, Result } from "../types/common";
import type {
  BatchEmailParams,
  Email,
  EmailDetail,
  ListEmailsParams,
  SandboxEmail,
  SendBatchResponse,
  SendEmailParams,
  SendEmailResponse,
  SimulateEmailParams,
  UpdateEmailParams,
} from "../types/emails";

const BATCH = inArray(KEEP.sendEmail);

// Each recipient field as an array, also for one address.
function recipientLists<P extends object>(params: P): P {
  const out = { ...params } as Record<string, unknown>;
  for (const field of ["to", "cc", "bcc", "replyTo"]) if (typeof out[field] === "string") out[field] = [out[field]];
  return out as P;
}

const EMAILS_HTTP = new WeakMap<object, HttpClient>();

async function sendWithHttp(
  http: HttpClient,
  params: SendEmailParams,
  options?: RequestOptions,
): Promise<IsentResponse<SendEmailResponse>> {
  const encoded = await encodeEmailBody(
    params,
    http.config.fetch,
    {
      signal: options?.signal,
      timeout: options?.timeout ?? http.config.timeout,
    },
    recipientLists,
  );
  if (!encoded.ok) return { data: null, error: encoded.error, headers: null };
  return http.requestResult<SendEmailResponse>(
    { method: "POST", path: "/emails", body: encoded.body, idempotent: true, keepBody: KEEP.sendEmail },
    options,
  );
}

// Internal non-throwing send path for SDK transports (e.g. Nodemailer): only real SDK `Emails` instances are registered.
export async function sendEmailResult(
  emails: Emails<boolean>,
  params: SendEmailParams,
  options?: RequestOptions,
): Promise<IsentResponse<SendEmailResponse> | null> {
  const http = EMAILS_HTTP.get(emails);
  return http ? sendWithHttp(http, params, options) : null;
}

export class Emails<TThrow extends boolean = false> extends Resource<TThrow> {
  constructor(http: HttpClient) {
    super(http);
    EMAILS_HTTP.set(this, http);
  }

  /**
   * Send one email now, or at `scheduledAt`. Idempotent: an Idempotency-Key is sent for you. Attachments can be
   * bytes, a Blob, a file `path` (Node.js, Bun, Deno) or a `url`, encoded before sending; downloads honour the
   * request's `signal` and `timeout` (failing as `aborted` or `timeout`). `POST /emails`
   */
  async send(params: SendEmailParams, options?: RequestOptions): Result<SendEmailResponse, TThrow> {
    const result = await sendWithHttp(this.http, params, options);
    if (result.error && this.http.config.throwOnError) throw result.error;
    return result as Awaited<Result<SendEmailResponse, TThrow>>;
  }

  /** Send 1 to 100 emails in one request, validated together; no attachments or scheduling. Idempotent. `POST /emails/batch` */
  async batch(emails: BatchEmailParams[], options?: RequestOptions): Result<SendBatchResponse, TThrow> {
    const index = emails.findIndex((email) => email.attachments !== undefined || email.scheduledAt !== undefined);
    if (index !== -1) {
      const message = `Batch email ${index} has attachments or scheduledAt: use emails.send.`;
      return this.http.fail(new IsentError({ name: "validation_error", message, statusCode: null })) as Awaited<
        Result<SendBatchResponse, TThrow>
      >;
    }
    const body = emails.map(recipientLists);
    return this.request({ method: "POST", path: "/emails/batch", body, idempotent: true, keepBody: BATCH }, options);
  }

  /** Preview an email and a webhook event without sending, using an unrestricted test key. */
  simulate(params: SimulateEmailParams, options?: RequestOptions): Result<SandboxEmail, TThrow> {
    return this.request(
      {
        method: "POST",
        path: "/sandbox/emails",
        body: params,
        keepBody: KEEP.simulateEmail,
        keepResponse: KEEP.sandboxEmail,
      },
      options,
    );
  }

  /** One page of sent emails, newest first, without bodies. `GET /emails` */
  list(params: ListEmailsParams = {}, options?: RequestOptions): Result<List<Email>, TThrow> {
    return this.request({ method: "GET", path: "/emails", query: params }, options);
  }

  /** Every sent email from `params.after` on, fetching pages as you go. */
  iterate(params: ListEmailsParams = {}, options?: RequestOptions): AsyncGenerator<Email, void, undefined> {
    return this.paginate(
      (after) => this.http.request<List<Email>>({ method: "GET", path: "/emails", query: { ...params, after } }, options),
      params.after,
    );
  }

  /** An email with its content and delivery events. `GET /emails/:id` */
  get(id: string, options?: RequestOptions): Result<EmailDetail, TThrow> {
    return this.request({ method: "GET", path: `/emails/${encodePath(id)}`, keepResponse: KEEP.emailDetail }, options);
  }

  /** Reschedule a scheduled email. `PATCH /emails/:id` */
  update(id: string, params: UpdateEmailParams, options?: RequestOptions): Result<Email, TThrow> {
    return this.request({ method: "PATCH", path: `/emails/${encodePath(id)}`, body: params }, options);
  }

  /** Cancel a scheduled email. `POST /emails/:id/cancel` */
  cancel(id: string, options?: RequestOptions): Result<Email, TThrow> {
    return this.request({ method: "POST", path: `/emails/${encodePath(id)}/cancel` }, options);
  }
}
