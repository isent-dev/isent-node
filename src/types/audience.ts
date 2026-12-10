import type { Camelize, PaginationParams } from "./common";

/* Contacts */

export type ContactPropertyValue = string | number | boolean | null;

export interface WireContact {
  object: "contact";
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  /** Unsubscribed from every broadcast. */
  unsubscribed: boolean;
  properties: Record<string, ContactPropertyValue>;
  created_at: string;
  updated_at: string;
}

export interface WireContactTopic {
  id: string;
  name: string;
  /** Whether the contact receives broadcasts sent to this topic. */
  subscribed: boolean;
}

export interface TopicSubscription {
  /** Topic id. */
  id: string;
  subscribed: boolean;
}

export interface WireCreateContactBody {
  email: string;
  first_name?: string;
  last_name?: string;
  unsubscribed?: boolean;
  properties?: Record<string, ContactPropertyValue>;
  topics?: TopicSubscription[];
  segment_ids?: string[];
}

export interface WireUpdateContactBody {
  first_name?: string | null;
  last_name?: string | null;
  unsubscribed?: boolean;
  properties?: Record<string, ContactPropertyValue>;
  topics?: TopicSubscription[];
}

export interface Contact extends Camelize<WireContact> {}
export interface ContactTopic extends Camelize<WireContactTopic> {}

export interface ListContactsParams extends PaginationParams {
  /** Matches email, first name and last name. */
  search?: string;
  /** Only contacts in this segment. */
  segmentId?: string;
}

export interface CreateContactParams {
  email: string;
  firstName?: string;
  lastName?: string;
  unsubscribed?: boolean;
  /** Your own fields, sent as given. */
  properties?: Record<string, ContactPropertyValue>;
  topics?: TopicSubscription[];
  segmentIds?: string[];
}

export interface UpdateContactParams {
  firstName?: string | null;
  lastName?: string | null;
  /** true unsubscribes from every broadcast. */
  unsubscribed?: boolean;
  /** Merged into the contact's properties. */
  properties?: Record<string, ContactPropertyValue>;
  topics?: TopicSubscription[];
}

/* Segments */

export interface WireSegment {
  object: "segment";
  id: string;
  name: string;
  filter: Record<string, unknown> | null;
  contacts_count: number;
  created_at: string;
}

export interface WireSegmentContactsAdded {
  object: "segment";
  id: string;
  /** Contacts found and added (unknown ones are skipped). */
  added: number;
  contacts_count: number;
}

export interface WireSegmentContactRemoved {
  object: "segment";
  id: string;
  contacts_count: number;
}

export interface WireCreateSegmentBody {
  name: string;
  filter?: Record<string, unknown>;
}

export interface WireUpdateSegmentBody {
  name?: string;
  filter?: Record<string, unknown> | null;
}

export interface WireAddSegmentContactsBody {
  contact_ids?: string[];
  emails?: string[];
}

export interface Segment extends Camelize<WireSegment> {}
export interface SegmentContactsAdded extends Camelize<WireSegmentContactsAdded> {}
export interface SegmentContactRemoved extends Camelize<WireSegmentContactRemoved> {}

export interface CreateSegmentParams {
  /** 1 to 100 characters. */
  name: string;
  filter?: Record<string, unknown>;
}

export interface UpdateSegmentParams {
  name?: string;
  filter?: Record<string, unknown> | null;
}

export interface AddSegmentContactsParams {
  /** Up to 1000. */
  contactIds?: string[];
  /** Up to 1000. */
  emails?: string[];
}

/* Topics */

export type TopicSubscriptionDefault = "opt_in" | "opt_out";

export interface WireTopic {
  object: "topic";
  id: string;
  name: string;
  description: string | null;
  default_subscription: TopicSubscriptionDefault;
  visibility: "public" | "private";
  created_at: string;
}

export interface WireCreateTopicBody {
  name: string;
  description?: string;
  default_subscription?: TopicSubscriptionDefault;
  visibility?: "public" | "private";
}

export interface WireUpdateTopicBody {
  name?: string;
  description?: string | null;
  default_subscription?: TopicSubscriptionDefault;
  visibility?: "public" | "private";
}

export interface Topic extends Camelize<WireTopic> {}

export interface CreateTopicParams {
  /** 1 to 100 characters. */
  name: string;
  /** Up to 300 characters. */
  description?: string;
  /** opt_in (default) reaches only contacts who said yes; opt_out reaches everyone who did not say no. */
  defaultSubscription?: TopicSubscriptionDefault;
  /** Default public. */
  visibility?: "public" | "private";
}

export interface UpdateTopicParams {
  name?: string;
  description?: string | null;
  defaultSubscription?: TopicSubscriptionDefault;
  visibility?: "public" | "private";
}

/* Suppressions */

export type SuppressionReason = "bounce" | "complaint" | "unsubscribe" | "manual";

export interface WireSuppression {
  object: "suppression";
  id: string;
  email: string;
  reason: SuppressionReason;
  /** The email that bounced or was marked as spam. */
  source_email_id: string | null;
  detail: string | null;
  created_at: string;
}

export interface WireDeletedSuppression {
  object: "suppression";
  id: string;
  email: string;
  deleted: true;
}

export interface WireCreateSuppressionBody {
  email: string;
  detail?: string;
}

export interface Suppression extends Camelize<WireSuppression> {}
export interface DeletedSuppression extends Camelize<WireDeletedSuppression> {}

export interface ListSuppressionsParams extends PaginationParams {
  reason?: SuppressionReason;
  /** Matches the address. */
  search?: string;
}

export interface CreateSuppressionParams {
  email: string;
  /** Up to 300 characters. */
  detail?: string;
}
