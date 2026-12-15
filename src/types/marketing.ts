import type { Camelize, PaginationParams } from "./common";

/* Broadcasts */

export type BroadcastStatus = "draft" | "scheduled" | "held" | "sending" | "sent" | "canceled";

export interface WireBroadcast {
  object: "broadcast";
  id: string;
  name: string;
  segment_id: string | null;
  topic_id: string | null;
  template_id: string | null;
  from: string | null;
  reply_to: string | null;
  subject: string;
  preview_text: string | null;
  html: string | null;
  text: string | null;
  status: BroadcastStatus;
  recipient_count: number | null;
  scheduled_at: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface WireUpdateBroadcastBody {
  name?: string;
  segment_id?: string | null;
  topic_id?: string | null;
  template_id?: string | null;
  from?: string | null;
  reply_to?: string | null;
  subject?: string;
  preview_text?: string | null;
  html?: string | null;
  text?: string | null;
}

export interface WireCreateBroadcastBody extends WireUpdateBroadcastBody {
  name: string;
}

export interface WireSendBroadcastBody {
  scheduled_at?: string;
}

export interface Broadcast extends Camelize<WireBroadcast> {}

export interface ListBroadcastsParams extends PaginationParams {}

export interface UpdateBroadcastParams {
  /** 1 to 120 characters. */
  name?: string;
  /** Audience segment; null sends to every contact. */
  segmentId?: string | null;
  /** Limit to contacts subscribed to this topic. */
  topicId?: string | null;
  templateId?: string | null;
  /** null clears it. */
  from?: string | null;
  replyTo?: string | null;
  subject?: string;
  /** Up to 200 characters. */
  previewText?: string | null;
  /** Can use {{first_name}}, {{last_name}}, {{email}}, contact properties and {{{unsubscribe_url}}}. */
  html?: string | null;
  text?: string | null;
}

export interface CreateBroadcastParams extends UpdateBroadcastParams {
  name: string;
}

export interface SendBroadcastParams {
  /** A Date, ISO 8601, or "in 1 hour". Leave out to send now. */
  scheduledAt?: string | Date;
}

/* Templates */

export type TemplateVariableType = "string" | "number" | "url" | "date";

export interface TemplateVariable {
  key: string;
  type: TemplateVariableType;
  fallback?: string;
  /**
   * true: a send fails unless it passes this variable (the fallback is not used). false: optional, empty when neither
   * a value nor a fallback is given. Left out: the fallback, else the send fails.
   */
  required?: boolean;
}

/** A variable you declare: `{{key}}` (escaped) or `{{{key}}}` (raw) in the content. */
export interface TemplateVariableInput {
  /** Starts with a letter or underscore; letters, digits, `_`, `.` and `-`. */
  key: string;
  type: TemplateVariableType;
  fallback?: string;
  /** true: sends fail unless they pass it. false: optional (empty without a fallback). */
  required?: boolean;
}

export interface WireTemplate {
  object: "template";
  id: string;
  name: string;
  alias: string | null;
  subject: string;
  /** The preheader inbox lists show after the subject. Sends add it to the top of the html, hidden. */
  preview_text: string | null;
  /**
   * visual: built in the dashboard's visual editor, which renders html and text. html: html written by hand. Setting
   * html through the API makes a template html.
   */
  editor: "visual" | "html";
  from: string | null;
  reply_to: string | null;
  html: string;
  text: string | null;
  variables: TemplateVariable[];
  status: "draft" | "published";
  published_version: number | null;
  created_at: string;
  updated_at: string;
}

export interface WireCreateTemplateBody {
  name: string;
  alias?: string;
  subject?: string;
  preview_text?: string;
  from?: string;
  reply_to?: string;
  html?: string;
  text?: string;
  variables?: TemplateVariableInput[];
}

export interface WireUpdateTemplateBody {
  name?: string;
  alias?: string | null;
  subject?: string;
  preview_text?: string | null;
  from?: string | null;
  reply_to?: string | null;
  html?: string;
  text?: string | null;
  variables?: TemplateVariableInput[];
}

export interface Template extends Camelize<WireTemplate> {}

export interface CreateTemplateParams {
  /** 1 to 120 characters. */
  name: string;
  /** Lowercase letters, digits and dashes; use it in place of the id. */
  alias?: string;
  subject?: string;
  /** Up to 500 characters: the preheader inbox lists show after the subject; sends add it to the top of the html, hidden. */
  previewText?: string;
  from?: string;
  replyTo?: string;
  html?: string;
  text?: string;
  /** Variables used in the content but not declared are added as strings. */
  variables?: TemplateVariableInput[];
}

export interface UpdateTemplateParams {
  name?: string;
  alias?: string | null;
  subject?: string;
  /** Up to 500 characters; null clears it. */
  previewText?: string | null;
  from?: string | null;
  replyTo?: string | null;
  /** Setting html makes the template an html template (`editor: "html"`). */
  html?: string;
  text?: string | null;
  variables?: TemplateVariableInput[];
}

/* Events */

export type AutomationRunStatus = "running" | "waiting" | "completed" | "failed" | "canceled" | "exited";

export interface WireAutomationRun {
  object: "automation_run";
  id: string;
  automation_id: string;
  status: AutomationRunStatus;
}

export interface WireEventAccepted {
  object: "event";
  event: string;
  /** The contact the event is about (created when the email was new). */
  contact_id: string;
  /** The automation runs this event started. */
  runs: WireAutomationRun[];
  /** True when the monthly allowance blocked additional matching runs. */
  limit_reached?: boolean;
}

export interface WireSendEventBody {
  event: string;
  contact_id?: string;
  email?: string;
  payload?: Record<string, unknown>;
}

export interface AutomationRun extends Camelize<WireAutomationRun> {}
export interface EventAccepted extends Camelize<WireEventAccepted> {}

export interface SendEventParams {
  /** Event name, 2 to 64 characters, for example user.signed_up. */
  event: string;
  /** The contact the event is about. */
  contactId?: string;
  /** Or the contact's email; an unknown address becomes a new contact. */
  email?: string;
  /** A JSON object for the automation's blocks (`trigger.data`), up to 16 KB. Sent as given. */
  payload?: Record<string, unknown>;
}
