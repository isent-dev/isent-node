/**
 * Every object, enum and query parameter of the contract (openapi/isent.openapi.json), mapped to the SDK type that
 * carries it. The compiler checks each entry against the spec itself: an entry fails to compile when the spec object at
 * its location has a property the SDK type lacks, or when an enum witness lists a value the SDK type lacks.
 * `spec.test.ts` then checks that every location of the spec has an entry, and that the spec's enum values and query
 * parameters are all in the witnesses. So a field, an enum value or a parameter the API gains fails a test.
 *
 * Locations: a schema (`ApiKey`), a property path into it (`EmailBouncedEvent.data.event`, `[]` for array items), or a
 * request body (`POST /templates`, `POST /templates.variables[]`, `PATCH /contacts/{id}/topics[]`).
 */
import type specJson from "../openapi/isent.openapi.json";
import type {
  AddSegmentContactsParams,
  Attachment,
  BounceReport,
  ClickReport,
  ComplaintReport,
  CreateApiKeyParams,
  CreateBroadcastParams,
  CreateContactParams,
  CreateDomainParams,
  CreateSegmentParams,
  CreateSuppressionParams,
  CreateTemplateParams,
  CreateTopicParams,
  CreateWebhookParams,
  DelayReport,
  DeliveryReport,
  EmailTag,
  ListBroadcastsParams,
  ListContactsParams,
  ListEmailsParams,
  ListReceivedEmailsParams,
  ListSuppressionsParams,
  ListWebhookDeliveriesParams,
  OpenReport,
  SendBroadcastParams,
  SendEmailParams,
  SendEventParams,
  SimulateEmailParams,
  Snakify,
  TemplateVariable,
  TemplateVariableInput,
  TestWebhookParams,
  TopicSubscription,
  UpdateBroadcastParams,
  UpdateContactParams,
  UpdateDomainParams,
  UpdateEmailParams,
  UpdateSegmentParams,
  UpdateTemplateParams,
  UpdateTopicParams,
  UpdateWebhookParams,
  WireAddSegmentContactsBody,
  WireApiError,
  WireApiKey,
  WireApiKeyCreated,
  WireAutomationRun,
  WireBroadcast,
  WireContact,
  WireContactTopic,
  WireCreateApiKeyBody,
  WireCreateBroadcastBody,
  WireCreateContactBody,
  WireCreateDomainBody,
  WireCreateSegmentBody,
  WireCreateSuppressionBody,
  WireCreateTemplateBody,
  WireCreateTopicBody,
  WireCreateWebhookBody,
  WireDeletedObject,
  WireDeletedSuppression,
  WireDnsRecord,
  WireDomain,
  WireEmail,
  WireEmailAttachmentMeta,
  WireEmailDetail,
  WireEmailEvent,
  WireEmailReceivedData,
  WireEventAccepted,
  WireInboundAttachment,
  WireList,
  WireReceivedEmail,
  WireReceivedEmailAttachment,
  WireReceivedEmailDetail,
  WireSandboxEmail,
  WireSegment,
  WireSegmentContactRemoved,
  WireSegmentContactsAdded,
  WireSendBatchResponse,
  WireSendBroadcastBody,
  WireSendEmailBody,
  WireSendEmailResponse,
  WireSendEventBody,
  WireSuppression,
  WireTemplate,
  WireTestWebhookBody,
  WireTopic,
  WireUpdateBroadcastBody,
  WireUpdateContactBody,
  WireUpdateDomainBody,
  WireUpdateEmailBody,
  WireUpdateSegmentBody,
  WireUpdateTemplateBody,
  WireUpdateTopicBody,
  WireUpdateWebhookBody,
  WireWebhook,
  WireWebhookDelivery,
  WireWebhookEvent,
  WireWebhookEventData,
  WireWebhookWithSecret,
} from "../src/index";

/* The spec's types, as the compiler reads the JSON file (property names are kept; string values are not). */

type Spec = typeof specJson;
type Schemas = Spec["components"]["schemas"];
type Paths = Spec["paths"];

type Items<S> = S extends { items: infer I } ? I : never;
/** One step into a schema: `name` (a property) or `name[]` (its items). */
type Step<S, K extends string> = K extends `${infer P}[]`
  ? Items<Step<S, P>>
  : S extends { properties: infer Ps }
    ? K extends keyof Ps
      ? Ps[K]
      : never
    : never;
type Walk<S, L extends string> = L extends `${infer K}.${infer Rest}` ? Walk<Step<S, K>, Rest> : Step<S, L>;
type BodyOf<P extends string, M extends string> = P extends keyof Paths
  ? Paths[P] extends Record<M, { requestBody: { content: { "application/json": { schema: infer S } } } }>
    ? S
    : never
  : never;
/** A request body location: `POST /templates`, `PATCH /contacts/{id}/topics[]`, `POST /templates.variables[]`. */
type Body<M extends string, L extends string> = L extends `${infer P}.${infer Rest}`
  ? Walk<Body<M, P>, Rest>
  : L extends `${infer P}[]`
    ? Items<BodyOf<P, M>>
    : BodyOf<L, M>;
/** The spec object at a location (never when there is none). */
type At<L extends string> = L extends `${infer M} ${infer Rest}`
  ? Body<Lowercase<M>, Rest>
  : L extends `${infer N}.${infer Rest}`
    ? N extends keyof Schemas
      ? Walk<Schemas[N], Rest>
      : never
    : L extends keyof Schemas
      ? Schemas[L]
      : never;
type SpecKeys<S> = S extends { properties: infer Ps } ? keyof Ps & string : never;

/* The SDK side. */

/** The keys of T, or of any of its members when it is a union (an attachment is one of three shapes). */
type KeysOf<T> = T extends unknown ? keyof T : never;
type ElementOf<T> = T extends readonly (infer U)[] ? U : T;
/** Spec properties at L that T lacks. */
type Missing<L extends string, T> = Exclude<SpecKeys<At<L>>, KeysOf<T>>;
/** The label itself when it names a spec object that T covers; otherwise an intersection the label fails to match. */
type Checked<L extends string, T> = [At<L>] extends [never]
  ? { "no object in the spec at": L }
  : [Missing<L, T>] extends [never]
    ? unknown
    : { "the SDK type lacks": Missing<L, T> };
/** Witnesses of a property's enum values, each one checked against the SDK type. */
type Enums<T> = { [K in keyof T & string]?: readonly (ElementOf<NonNullable<T[K]>> | Extract<T[K], null>)[] };

/** Locations covered, with their enum witnesses (property → values). */
export const SHAPES: Map<string, Record<string, readonly unknown[]>> = new Map();

/**
 * `cover<WireApiKey>()("ApiKey", { permission: ["full_access", "sending_access"] })`. A request body is checked
 * against its wire type and, as `Also`, the SDK params (snake_cased). Enum witnesses follow the first type.
 */
const cover =
  <T, Also = T>() =>
  <const L extends string>(label: L & Checked<L, T> & Checked<L, Also>, enums: Enums<T> = {}): void => {
    SHAPES.set(label, { ...SHAPES.get(label), ...(enums as Record<string, readonly unknown[]>) });
  };

/** Query parameters the SDK takes per list operation, with enum witnesses. */
export const QUERIES: Map<string, { names: readonly string[]; enums: Record<string, readonly unknown[]> }> = new Map();

const query =
  <T>() =>
  (label: `GET ${string}`, names: readonly (keyof Snakify<T> & string)[], enums: Enums<Snakify<T>> = {}): void => {
    QUERIES.set(label, { names, enums: enums as Record<string, readonly unknown[]> });
  };

type Event<T extends WireWebhookEvent["type"]> = Extract<WireWebhookEvent, { type: T }>;
type EventData<T extends keyof WireWebhookEventData> = WireWebhookEventData[T];

const EMAIL_STATUS = [
  "queued",
  "scheduled",
  "sent",
  "delivered",
  "delivery_delayed",
  "opened",
  "clicked",
  "bounced",
  "complained",
  "suppressed",
  "failed",
  "canceled",
] as const;
const DOMAIN_STATUS = ["not_started", "pending", "verified", "temporary_failure", "failed"] as const;
const PERMISSION = ["full_access", "sending_access"] as const;
const VARIABLE_TYPE = ["string", "number", "url", "date"] as const;
const TOPIC_ENUMS = { default_subscription: ["opt_in", "opt_out"], visibility: ["public", "private"] } as const;
const WEBHOOK_STATUS = ["enabled", "disabled"] as const;
const SUPPRESSION_REASON = ["bounce", "complaint", "unsubscribe", "manual"] as const;

/* Schemas (responses and shared shapes). */

cover<WireApiError>()("ApiError", {
  name: [
    "validation_error",
    "missing_api_key",
    "invalid_api_key",
    "restricted_api_key",
    "forbidden",
    "not_found",
    "conflict",
    "rate_limit_exceeded",
    "daily_quota_exceeded",
    "monthly_quota_exceeded",
    "plan_limit_reached",
    "sending_restricted",
    "daily_limit_reached",
    "email_not_verified",
    "sending_paused",
    "invalid_from_address",
    "invalid_attachment",
    "invalid_scheduled_at",
    "invalid_idempotency_key",
    "invalid_idempotent_request",
    "concurrent_idempotent_requests",
    "invalid_signature",
    "not_implemented",
    "internal_server_error",
  ],
});
cover<WireApiKey>()("ApiKey", { permission: PERMISSION });
cover<WireApiKeyCreated>()("ApiKeyCreated", { permission: PERMISSION });
cover<WireList<WireApiKey>>()("ApiKeyList");
cover<WireAutomationRun>()("AutomationRun", { status: ["running", "waiting", "completed", "failed", "canceled", "exited"] });
cover<WireBroadcast>()("Broadcast", { status: ["draft", "scheduled", "held", "sending", "sent", "canceled"] });
cover<WireList<WireBroadcast>>()("BroadcastList");
cover<WireContact>()("Contact");
cover<WireList<WireContact>>()("ContactList");
cover<WireContactTopic>()("ContactTopic");
cover<WireList<WireContactTopic>>()("ContactTopicList");
cover<WireDeletedObject>()("DeletedObject", {
  object: ["domain", "api_key", "contact", "segment", "topic", "broadcast", "template", "webhook"],
});
cover<WireDeletedSuppression>()("DeletedSuppression");
cover<WireDnsRecord>()("DnsRecord", {
  record: ["ownership", "dkim", "spf", "dmarc", "receiving", "tracking"],
  type: ["TXT", "MX", "CNAME"],
  status: DOMAIN_STATUS,
});
cover<WireDomain>()("Domain", { status: DOMAIN_STATUS, tls: ["opportunistic", "enforced"], ip_pool: ["shared", "dedicated"] });
cover<WireList<WireDomain>>()("DomainList");
cover<WireEmail>()("Email", { status: EMAIL_STATUS, last_event: EMAIL_STATUS });
cover<WireEmailAttachmentMeta>()("EmailAttachment");
cover<WireEmailDetail>()("EmailDetail", { status: EMAIL_STATUS, last_event: EMAIL_STATUS });
cover<WireEmailEvent>()("EmailEvent", {
  type: [
    "scheduled",
    "sent",
    "delivered",
    "delivery_delayed",
    "opened",
    "clicked",
    "bounced",
    "complained",
    "suppressed",
    "failed",
    "received",
    "canceled",
  ],
});
cover<WireList<WireEmail>>()("EmailList");
cover<EmailTag>()("EmailTag");
cover<WireReceivedEmail>()("ReceivedEmail");
cover<WireReceivedEmailDetail>()("ReceivedEmailDetail");
cover<WireReceivedEmailAttachment>()("ReceivedEmailAttachment", { disposition: ["attachment", "inline", null] });
cover<WireList<WireReceivedEmail>>()("ReceivedEmailList");
const SANDBOX_EVENTS = ["email.delivered", "email.bounced", "email.complained", "email.received"] as const;
cover<WireSandboxEmail>()("SandboxEmail");
cover<WireSandboxEmail["event"]>()("SandboxEmail.event", { type: SANDBOX_EVENTS });
cover<WireSandboxEmail["preview"]>()("SandboxEmail.preview");
cover<SimulateEmailParams>()("POST /sandbox/emails", { event: SANDBOX_EVENTS });
cover<WireEventAccepted>()("EventAccepted");
cover<WireSegment>()("Segment");
cover<WireSegmentContactRemoved>()("SegmentContactRemoved");
cover<WireSegmentContactsAdded>()("SegmentContactsAdded");
cover<WireList<WireSegment>>()("SegmentList");
cover<WireSendBatchResponse>()("SendBatchResponse");
cover<WireSendBatchResponse["data"][number]>()("SendBatchResponse.data[]");
cover<WireSendEmailBody, Snakify<SendEmailParams>>()("SendEmailRequest");
cover<EmailTag>()("SendEmailRequest.tags[]");
cover<NonNullable<WireSendEmailBody["attachments"]>[number], Snakify<Attachment>>()("SendEmailRequest.attachments[]");
cover<NonNullable<WireSendEmailBody["template"]>, NonNullable<SendEmailParams["template"]>>()("SendEmailRequest.template");
cover<WireSendEmailResponse>()("SendEmailResponse");
cover<WireSuppression>()("Suppression", { reason: SUPPRESSION_REASON });
cover<WireList<WireSuppression>>()("SuppressionList");
cover<WireTemplate>()("Template", { editor: ["visual", "html"], status: ["draft", "published"] });
cover<WireList<WireTemplate>>()("TemplateList");
cover<TemplateVariable>()("TemplateVariable", { type: VARIABLE_TYPE });
cover<WireTopic>()("Topic", TOPIC_ENUMS);
cover<WireList<WireTopic>>()("TopicList");
cover<WireWebhook>()("Webhook", { status: WEBHOOK_STATUS });
cover<WireWebhookDelivery>()("WebhookDelivery", { status: ["pending", "retrying", "succeeded", "failed"] });
cover<WireList<WireWebhookDelivery>>()("WebhookDeliveryList");
cover<WireList<WireWebhook>>()("WebhookList");
cover<WireWebhookWithSecret>()("WebhookWithSecret", { status: WEBHOOK_STATUS });

/* Webhook events: `{ type, created_at, data }`, and each event's data. */

cover<Event<"contact.created">>()("ContactCreatedEvent");
cover<Event<"contact.updated">>()("ContactUpdatedEvent");
cover<Event<"contact.deleted">>()("ContactDeletedEvent");
cover<Event<"domain.created">>()("DomainCreatedEvent");
cover<Event<"domain.updated">>()("DomainUpdatedEvent");
cover<Event<"domain.deleted">>()("DomainDeletedEvent");
cover<Event<"email.bounced">>()("EmailBouncedEvent");
cover<EventData<"email.bounced">>()("EmailBouncedEvent.data");
cover<BounceReport>()("EmailBouncedEvent.data.event");
cover<Event<"email.clicked">>()("EmailClickedEvent");
cover<EventData<"email.clicked">>()("EmailClickedEvent.data");
cover<ClickReport>()("EmailClickedEvent.data.event");
cover<Event<"email.complained">>()("EmailComplainedEvent");
cover<EventData<"email.complained">>()("EmailComplainedEvent.data");
cover<ComplaintReport>()("EmailComplainedEvent.data.event");
cover<Event<"email.delivered">>()("EmailDeliveredEvent");
cover<EventData<"email.delivered">>()("EmailDeliveredEvent.data");
cover<DeliveryReport>()("EmailDeliveredEvent.data.event");
cover<Event<"email.delivery_delayed">>()("EmailDeliveryDelayedEvent");
cover<EventData<"email.delivery_delayed">>()("EmailDeliveryDelayedEvent.data");
cover<DelayReport>()("EmailDeliveryDelayedEvent.data.event");
cover<Event<"email.failed">>()("EmailFailedEvent");
cover<EventData<"email.failed">>()("EmailFailedEvent.data");
cover<NonNullable<EventData<"email.failed">["event"]>>()("EmailFailedEvent.data.event");
cover<Event<"email.opened">>()("EmailOpenedEvent");
cover<EventData<"email.opened">>()("EmailOpenedEvent.data");
cover<OpenReport>()("EmailOpenedEvent.data.event");
cover<Event<"email.received">>()("EmailReceivedEvent");
cover<WireEmailReceivedData>()("EmailReceivedEvent.data");
cover<WireInboundAttachment>()("EmailReceivedEvent.data.attachments[]");
cover<Event<"email.scheduled">>()("EmailScheduledEvent");
cover<EventData<"email.scheduled">>()("EmailScheduledEvent.data");
cover<Event<"email.sent">>()("EmailSentEvent");
cover<EventData<"email.sent">>()("EmailSentEvent.data");
cover<Event<"email.suppressed">>()("EmailSuppressedEvent");
cover<EventData<"email.suppressed">>()("EmailSuppressedEvent.data");

/* Request bodies: the wire type and the SDK params. */

cover<WireCreateApiKeyBody, Snakify<CreateApiKeyParams>>()("POST /api-keys", { permission: PERMISSION, mode: ["live", "test"] });
cover<WireCreateBroadcastBody, Snakify<CreateBroadcastParams>>()("POST /broadcasts");
cover<WireUpdateBroadcastBody, Snakify<UpdateBroadcastParams>>()("PATCH /broadcasts/{id}");
cover<WireSendBroadcastBody, Snakify<SendBroadcastParams>>()("POST /broadcasts/{id}/send");
cover<WireCreateContactBody, Snakify<CreateContactParams>>()("POST /contacts");
cover<TopicSubscription>()("POST /contacts.topics[]");
cover<WireUpdateContactBody, Snakify<UpdateContactParams>>()("PATCH /contacts/{id}");
cover<TopicSubscription>()("PATCH /contacts/{id}.topics[]");
cover<TopicSubscription>()("PATCH /contacts/{id}/topics[]");
cover<WireCreateDomainBody, Snakify<CreateDomainParams>>()("POST /domains", { tls: ["opportunistic", "enforced"] });
cover<WireUpdateDomainBody, Snakify<UpdateDomainParams>>()("PATCH /domains/{id}", {
  tls: ["opportunistic", "enforced"],
  ip_pool: ["shared", "dedicated"],
});
cover<WireUpdateEmailBody, Snakify<UpdateEmailParams>>()("PATCH /emails/{id}");
cover<WireSendEventBody, Snakify<SendEventParams>>()("POST /events");
cover<WireCreateSegmentBody, Snakify<CreateSegmentParams>>()("POST /segments");
cover<WireUpdateSegmentBody, Snakify<UpdateSegmentParams>>()("PATCH /segments/{id}");
cover<WireAddSegmentContactsBody, Snakify<AddSegmentContactsParams>>()("POST /segments/{id}/contacts");
cover<WireCreateSuppressionBody, Snakify<CreateSuppressionParams>>()("POST /suppressions");
cover<WireCreateTemplateBody, Snakify<CreateTemplateParams>>()("POST /templates");
cover<TemplateVariableInput>()("POST /templates.variables[]", { type: VARIABLE_TYPE });
cover<WireUpdateTemplateBody, Snakify<UpdateTemplateParams>>()("PATCH /templates/{id}");
cover<TemplateVariableInput>()("PATCH /templates/{id}.variables[]", { type: VARIABLE_TYPE });
cover<WireCreateTopicBody, Snakify<CreateTopicParams>>()("POST /topics", TOPIC_ENUMS);
cover<WireUpdateTopicBody, Snakify<UpdateTopicParams>>()("PATCH /topics/{id}", TOPIC_ENUMS);
cover<WireCreateWebhookBody, Snakify<CreateWebhookParams>>()("POST /webhooks");
cover<WireUpdateWebhookBody, Snakify<UpdateWebhookParams>>()("PATCH /webhooks/{id}", { status: WEBHOOK_STATUS });
cover<WireTestWebhookBody, Snakify<TestWebhookParams>>()("POST /webhooks/{id}/test");

/* Query parameters. */

query<ListBroadcastsParams>()("GET /broadcasts", ["limit", "after"]);
query<ListContactsParams>()("GET /contacts", ["search", "segment_id", "limit", "after"]);
query<ListReceivedEmailsParams>()("GET /received-emails", ["limit", "after", "query", "recipient", "domain_id"]);
query<ListEmailsParams>()("GET /emails", ["limit", "after"]);
query<ListSuppressionsParams>()("GET /suppressions", ["reason", "search", "limit", "after"], { reason: SUPPRESSION_REASON });
query<ListWebhookDeliveriesParams>()("GET /webhooks/{id}/deliveries", ["limit", "after"]);
