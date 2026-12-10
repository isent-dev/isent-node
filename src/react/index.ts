/**
 * `isent/react`: the same client, with `react` on emails.send and emails.batch, rendered by `@react-email/render`
 * (an optional peer dependency you install with React). Nothing here is loaded by the core `isent` entry.
 *
 *   import { Isent } from "@isent/isent/react";
 *   await isent.emails.send({ from, to, subject, react: <Welcome name="Amira" /> });
 */
import { render } from "@react-email/render";
import type { ReactNode } from "react";
import { Isent as CoreIsent, type IsentOptions } from "../client";
import type { HttpClient } from "../core/http";
import { Emails } from "../resources/emails";
import type { RequestOptions, Result } from "../types/common";
import type { BatchEmailParams, SendBatchResponse, SendEmailParams, SendEmailResponse } from "../types/emails";

export interface ReactEmailFields {
  /** A React Email element. Rendered to `html`, and to `text` unless you pass one. */
  react?: ReactNode;
}

export type ReactSendEmailParams = SendEmailParams & ReactEmailFields;
export type ReactBatchEmailParams = BatchEmailParams & ReactEmailFields;

/** Render `react` into `html` (and `text` when it is not given). */
export async function renderReact<P extends ReactEmailFields & { html?: string; text?: string }>(params: P): Promise<Omit<P, "react">> {
  const { react, ...rest } = params;
  if (react === undefined || react === null) return rest;
  const [html, text] = await Promise.all([render(react), rest.text === undefined ? render(react, { plainText: true }) : rest.text]);
  return { ...rest, html, text };
}

export class ReactEmails<TThrow extends boolean = false> extends Emails<TThrow> {
  override async send(params: ReactSendEmailParams, options?: RequestOptions): Result<SendEmailResponse, TThrow> {
    return super.send((await renderReact(params)) as SendEmailParams, options);
  }

  override async batch(emails: ReactBatchEmailParams[], options?: RequestOptions): Result<SendBatchResponse, TThrow> {
    return super.batch((await Promise.all(emails.map(renderReact))) as BatchEmailParams[], options);
  }
}

/** The isent client, with React Email support on `emails.send` and `emails.batch`. */
export class Isent<TThrow extends boolean = false> extends CoreIsent<TThrow> {
  declare readonly emails: ReactEmails<TThrow>;

  constructor(apiKey?: string, options: IsentOptions<TThrow> = {}) {
    super(apiKey, options);
  }

  protected override createEmails(http: HttpClient): ReactEmails<TThrow> {
    return new ReactEmails(http);
  }
}

export * from "../index";
