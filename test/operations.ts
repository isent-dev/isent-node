import type { Isent } from "../src/index";

/** Every SDK method, the operation it calls and the request it must send. Shared by resources.test.ts and spec.test.ts. */
export interface Operation {
  operationId: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  call: (isent: Isent) => Promise<unknown>;
  query?: Record<string, string>;
  body?: unknown;
  idempotent?: boolean;
}

export const operations: Operation[] = [
  {
    operationId: "receivedEmails.list",
    method: "GET",
    path: "/received-emails",
    call: (i) => i.receivedEmails.list({ limit: 5, domainId: "dom_1" }),
    query: { limit: "5", domain_id: "dom_1" },
  },
  { operationId: "receivedEmails.get", method: "GET", path: "/received-emails/em_1", call: (i) => i.receivedEmails.get("em_1") },
  {
    operationId: "receivedEmails.attachments.download",
    method: "GET",
    path: "/received-emails/em_1/attachments/att_1",
    call: (i) => i.receivedEmails.attachments.download("em_1", "att_1"),
  },
  {
    operationId: "emails.simulate",
    method: "POST",
    path: "/sandbox/emails",
    call: (i) => i.emails.simulate({ from: "a@x.dev", to: "b@y.dev", subject: "Hi", text: "hello", event: "email.delivered" }),
    body: { from: "a@x.dev", to: "b@y.dev", subject: "Hi", text: "hello", event: "email.delivered" },
  },
  // emails
  {
    operationId: "emails.send",
    method: "POST",
    path: "/emails",
    call: (i) => i.emails.send({ from: "a@x.dev", to: "b@y.dev", subject: "Hi", html: "<p>Hi</p>", replyTo: "c@x.dev" }),
    body: { from: "a@x.dev", to: ["b@y.dev"], subject: "Hi", html: "<p>Hi</p>", reply_to: ["c@x.dev"] },
    idempotent: true,
  },
  {
    operationId: "emails.batch",
    method: "POST",
    path: "/emails/batch",
    call: (i) => i.emails.batch([{ from: "a@x.dev", to: ["b@y.dev"], subject: "Hi", text: "Hi" }]),
    body: [{ from: "a@x.dev", to: ["b@y.dev"], subject: "Hi", text: "Hi" }],
    idempotent: true,
  },
  { operationId: "emails.list", method: "GET", path: "/emails", call: (i) => i.emails.list({ limit: 5 }), query: { limit: "5" } },
  { operationId: "emails.get", method: "GET", path: "/emails/em_1", call: (i) => i.emails.get("em_1") },
  {
    operationId: "emails.update",
    method: "PATCH",
    path: "/emails/em_1",
    call: (i) => i.emails.update("em_1", { scheduledAt: new Date("2030-01-02T03:04:05.000Z") }),
    body: { scheduled_at: "2030-01-02T03:04:05.000Z" },
  },
  { operationId: "emails.cancel", method: "POST", path: "/emails/em_1/cancel", call: (i) => i.emails.cancel("em_1") },
  // domains
  { operationId: "domains.list", method: "GET", path: "/domains", call: (i) => i.domains.list() },
  {
    operationId: "domains.create",
    method: "POST",
    path: "/domains",
    call: (i) => i.domains.create({ name: "mail.acme.com", returnPath: "bounce", openTracking: true }),
    body: { name: "mail.acme.com", return_path: "bounce", open_tracking: true },
  },
  { operationId: "domains.get", method: "GET", path: "/domains/dom_1", call: (i) => i.domains.get("dom_1") },
  { operationId: "domains.verify", method: "POST", path: "/domains/dom_1/verify", call: (i) => i.domains.verify("dom_1") },
  {
    operationId: "domains.update",
    method: "PATCH",
    path: "/domains/dom_1",
    call: (i) => i.domains.update("dom_1", { clickTracking: false, dedicatedIpId: null, trackingSubdomain: null }),
    body: { click_tracking: false, dedicated_ip_id: null, tracking_subdomain: null },
  },
  { operationId: "domains.delete", method: "DELETE", path: "/domains/dom_1", call: (i) => i.domains.remove("dom_1") },
  // api keys
  { operationId: "apiKeys.list", method: "GET", path: "/api-keys", call: (i) => i.apiKeys.list() },
  {
    operationId: "apiKeys.create",
    method: "POST",
    path: "/api-keys",
    call: (i) => i.apiKeys.create({ name: "ci", permission: "sending_access", domainId: "dom_1" }),
    body: { name: "ci", permission: "sending_access", domain_id: "dom_1" },
  },
  { operationId: "apiKeys.delete", method: "DELETE", path: "/api-keys/key_1", call: (i) => i.apiKeys.remove("key_1") },
  // contacts
  {
    operationId: "contacts.list",
    method: "GET",
    path: "/contacts",
    call: (i) => i.contacts.list({ search: "amira", segmentId: "seg_1", after: "con_0" }),
    query: { search: "amira", segment_id: "seg_1", after: "con_0" },
  },
  {
    operationId: "contacts.create",
    method: "POST",
    path: "/contacts",
    call: (i) => i.contacts.create({ email: "a@x.dev", firstName: "Amira", segmentIds: ["seg_1"] }),
    body: { email: "a@x.dev", first_name: "Amira", segment_ids: ["seg_1"] },
  },
  { operationId: "contacts.get", method: "GET", path: "/contacts/a+b@x.dev", call: (i) => i.contacts.get("a+b@x.dev") },
  {
    operationId: "contacts.update",
    method: "PATCH",
    path: "/contacts/con_1",
    call: (i) => i.contacts.update("con_1", { lastName: null, unsubscribed: true }),
    body: { last_name: null, unsubscribed: true },
  },
  { operationId: "contacts.delete", method: "DELETE", path: "/contacts/con_1", call: (i) => i.contacts.remove("con_1") },
  { operationId: "contacts.topics.list", method: "GET", path: "/contacts/con_1/topics", call: (i) => i.contacts.topics.list("con_1") },
  {
    operationId: "contacts.topics.update",
    method: "PATCH",
    path: "/contacts/con_1/topics",
    call: (i) => i.contacts.topics.update("con_1", [{ id: "top_1", subscribed: false }]),
    body: [{ id: "top_1", subscribed: false }],
  },
  // segments
  { operationId: "segments.list", method: "GET", path: "/segments", call: (i) => i.segments.list() },
  {
    operationId: "segments.create",
    method: "POST",
    path: "/segments",
    call: (i) => i.segments.create({ name: "VIP" }),
    body: { name: "VIP" },
  },
  { operationId: "segments.get", method: "GET", path: "/segments/seg_1", call: (i) => i.segments.get("seg_1") },
  {
    operationId: "segments.update",
    method: "PATCH",
    path: "/segments/seg_1",
    call: (i) => i.segments.update("seg_1", { filter: null }),
    body: { filter: null },
  },
  { operationId: "segments.delete", method: "DELETE", path: "/segments/seg_1", call: (i) => i.segments.remove("seg_1") },
  {
    operationId: "segments.contacts.add",
    method: "POST",
    path: "/segments/seg_1/contacts",
    call: (i) => i.segments.contacts.add("seg_1", { contactIds: ["con_1"], emails: ["a@x.dev"] }),
    body: { contact_ids: ["con_1"], emails: ["a@x.dev"] },
  },
  {
    operationId: "segments.contacts.remove",
    method: "DELETE",
    path: "/segments/seg_1/contacts/con_1",
    call: (i) => i.segments.contacts.remove("seg_1", "con_1"),
  },
  // topics
  { operationId: "topics.list", method: "GET", path: "/topics", call: (i) => i.topics.list() },
  {
    operationId: "topics.create",
    method: "POST",
    path: "/topics",
    call: (i) => i.topics.create({ name: "News", defaultSubscription: "opt_out" }),
    body: { name: "News", default_subscription: "opt_out" },
  },
  { operationId: "topics.get", method: "GET", path: "/topics/top_1", call: (i) => i.topics.get("top_1") },
  {
    operationId: "topics.update",
    method: "PATCH",
    path: "/topics/top_1",
    call: (i) => i.topics.update("top_1", { description: null }),
    body: { description: null },
  },
  { operationId: "topics.delete", method: "DELETE", path: "/topics/top_1", call: (i) => i.topics.remove("top_1") },
  // broadcasts
  {
    operationId: "broadcasts.list",
    method: "GET",
    path: "/broadcasts",
    call: (i) => i.broadcasts.list({ limit: 2 }),
    query: { limit: "2" },
  },
  {
    operationId: "broadcasts.create",
    method: "POST",
    path: "/broadcasts",
    call: (i) => i.broadcasts.create({ name: "Launch", segmentId: "seg_1", previewText: "Soon" }),
    body: { name: "Launch", segment_id: "seg_1", preview_text: "Soon" },
  },
  { operationId: "broadcasts.get", method: "GET", path: "/broadcasts/bc_1", call: (i) => i.broadcasts.get("bc_1") },
  {
    operationId: "broadcasts.update",
    method: "PATCH",
    path: "/broadcasts/bc_1",
    call: (i) => i.broadcasts.update("bc_1", { topicId: null, from: null }),
    body: { topic_id: null, from: null },
  },
  {
    operationId: "broadcasts.send",
    method: "POST",
    path: "/broadcasts/bc_1/send",
    call: (i) => i.broadcasts.send("bc_1", { scheduledAt: "in 1 hour" }),
    body: { scheduled_at: "in 1 hour" },
  },
  { operationId: "broadcasts.cancel", method: "POST", path: "/broadcasts/bc_1/cancel", call: (i) => i.broadcasts.cancel("bc_1") },
  { operationId: "broadcasts.delete", method: "DELETE", path: "/broadcasts/bc_1", call: (i) => i.broadcasts.remove("bc_1") },
  // templates
  { operationId: "templates.list", method: "GET", path: "/templates", call: (i) => i.templates.list() },
  {
    operationId: "templates.create",
    method: "POST",
    path: "/templates",
    call: (i) => i.templates.create({ name: "Welcome", replyTo: "r@x.dev", variables: [{ key: "first_name", type: "string" }] }),
    body: { name: "Welcome", reply_to: "r@x.dev", variables: [{ key: "first_name", type: "string" }] },
  },
  { operationId: "templates.get", method: "GET", path: "/templates/welcome", call: (i) => i.templates.get("welcome") },
  {
    operationId: "templates.update",
    method: "PATCH",
    path: "/templates/welcome",
    call: (i) => i.templates.update("welcome", { alias: null }),
    body: { alias: null },
  },
  { operationId: "templates.publish", method: "POST", path: "/templates/welcome/publish", call: (i) => i.templates.publish("welcome") },
  { operationId: "templates.delete", method: "DELETE", path: "/templates/welcome", call: (i) => i.templates.remove("welcome") },
  // events
  {
    operationId: "events.send",
    method: "POST",
    path: "/events",
    call: (i) => i.events.send({ event: "user.signed_up", contactId: "con_1" }),
    body: { event: "user.signed_up", contact_id: "con_1" },
    idempotent: true,
  },
  // webhooks
  { operationId: "webhooks.list", method: "GET", path: "/webhooks", call: (i) => i.webhooks.list() },
  {
    operationId: "webhooks.create",
    method: "POST",
    path: "/webhooks",
    call: (i) => i.webhooks.create({ url: "https://x.dev/hook", events: ["email.sent"] }),
    body: { url: "https://x.dev/hook", events: ["email.sent"] },
  },
  { operationId: "webhooks.get", method: "GET", path: "/webhooks/wh_1", call: (i) => i.webhooks.get("wh_1") },
  {
    operationId: "webhooks.update",
    method: "PATCH",
    path: "/webhooks/wh_1",
    call: (i) => i.webhooks.update("wh_1", { status: "disabled", description: null }),
    body: { status: "disabled", description: null },
  },
  { operationId: "webhooks.delete", method: "DELETE", path: "/webhooks/wh_1", call: (i) => i.webhooks.remove("wh_1") },
  {
    operationId: "webhooks.rotateSecret",
    method: "POST",
    path: "/webhooks/wh_1/rotate-secret",
    call: (i) => i.webhooks.rotateSecret("wh_1"),
  },
  {
    operationId: "webhooks.deliveries.list",
    method: "GET",
    path: "/webhooks/wh_1/deliveries",
    call: (i) => i.webhooks.deliveries.list("wh_1", { limit: 10 }),
    query: { limit: "10" },
  },
  {
    operationId: "webhooks.deliveries.replay",
    method: "POST",
    path: "/webhooks/wh_1/deliveries/del_1/replay",
    call: (i) => i.webhooks.deliveries.replay("wh_1", "del_1"),
  },
  {
    operationId: "webhooks.test",
    method: "POST",
    path: "/webhooks/wh_1/test",
    call: (i) => i.webhooks.test("wh_1", { event: "email.sent" }),
    body: { event: "email.sent" },
  },
  // suppressions
  {
    operationId: "suppressions.list",
    method: "GET",
    path: "/suppressions",
    call: (i) => i.suppressions.list({ reason: "bounce" }),
    query: { reason: "bounce" },
  },
  {
    operationId: "suppressions.create",
    method: "POST",
    path: "/suppressions",
    call: (i) => i.suppressions.create({ email: "a@x.dev", detail: "asked" }),
    body: { email: "a@x.dev", detail: "asked" },
  },
  { operationId: "suppressions.delete", method: "DELETE", path: "/suppressions/a@x.dev", call: (i) => i.suppressions.remove("a@x.dev") },
];

/** The methods that page with `iterate`, by the operation they call. */
export const iterators: Record<string, (isent: Isent) => AsyncGenerator<{ id: string }>> = {
  "receivedEmails.list": (i) => i.receivedEmails.iterate(),
  "emails.list": (i) => i.emails.iterate(),
  "contacts.list": (i) => i.contacts.iterate(),
  "broadcasts.list": (i) => i.broadcasts.iterate(),
  "suppressions.list": (i) => i.suppressions.iterate(),
  "webhooks.deliveries.list": (i) => i.webhooks.deliveries.iterate("wh_1"),
};
