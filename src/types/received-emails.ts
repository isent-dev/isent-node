import type { Camelize, PaginationParams } from "./common";

export interface ListReceivedEmailsParams extends PaginationParams {
  /** Exact envelope recipient, case-insensitive. */
  recipient?: string;
  domainId?: string;
  /** Literal text in the sender, subject or plain-text body. */
  query?: string;
}

export interface WireReceivedEmail {
  object: "email";
  id: string;
  direction: "inbound";
  domain_id: string | null;
  from: string;
  to: string[];
  subject: string;
  envelope_recipient: string | null;
  received_at: string;
}

export interface WireReceivedEmailAttachment {
  id: string | null;
  filename: string;
  content_type: string;
  size: number;
  content_id: string | null;
  disposition: "attachment" | "inline" | null;
  available: boolean;
}

export interface WireReceivedEmailDetail extends WireReceivedEmail {
  cc: string[];
  reply_to: string[];
  text: string | null;
  html: string | null;
  headers: Record<string, string>;
  message_id: string | null;
  in_reply_to: string | null;
  error: string | null;
  attachments: WireReceivedEmailAttachment[];
}

export interface ReceivedEmail extends Camelize<WireReceivedEmail> {}
export interface ReceivedEmailAttachment extends Camelize<WireReceivedEmailAttachment> {}
export interface ReceivedEmailDetail extends Camelize<WireReceivedEmailDetail> {}
