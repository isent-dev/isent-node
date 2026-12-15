# isent

The official TypeScript SDK for the [isent](https://isent.dev) email API.

- Zero runtime dependencies: `fetch` and Web Crypto only.
- Runs on Node.js 18+, Bun, Deno, Cloudflare Workers and other edge runtimes. ESM and CommonJS, with types.
- Every API operation, camelCase in and out, with `{ data, error }` results or thrown errors.
- Automatic idempotency keys, safe retries and a timeout.
- Auto-pagination, attachment helpers, React Email, a Nodemailer transport and webhook verification.

## Install

```sh
npm install @isent/isent
# or: bun add @isent/isent · pnpm add @isent/isent · yarn add @isent/isent · deno add jsr:@isent/isent
```

## Quickstart

```ts
import { Isent } from "@isent/isent";

const isent = new Isent("is_live_..."); // or set ISENT_API_KEY and call new Isent()

const { data, error } = await isent.emails.send({
  from: "Acme <hello@mail.acme.com>",
  to: "amira@example.com",
  subject: "Welcome to Acme",
  html: "<p>Thanks for signing up.</p>",
});

if (error) {
  console.error(error.name, error.message);
} else {
  console.log(data.id);
}
```

Keep your API key on the server. Test keys (`is_test_...`) work the same way as live keys (`is_live_...`).

### Options

```ts
const isent = new Isent(process.env.ISENT_API_KEY, {
  baseUrl: "https://api.isent.dev/v1", // or ISENT_BASE_URL
  timeout: 30_000, // ms per attempt
  maxRetries: 2, // retries after the first attempt
  fetch: customFetch, // any fetch-compatible function
  headers: { "x-team": "growth" }, // sent with every request
  throwOnError: false,
});
```

Every method takes request options last: `{ idempotencyKey, signal, timeout, headers }`.

### Resources

`emails`, `receivedEmails` (with `receivedEmails.attachments`), `domains`, `apiKeys`, `contacts` (with `contacts.topics`), `segments` (with `segments.contacts`),
`topics`, `broadcasts`, `templates`, `events`, `webhooks` (with `webhooks.deliveries`) and `suppressions`. Method
names follow the API reference: `list`, `create`, `get`, `update`, `remove` and actions such as `emails.cancel`,
`domains.verify` or `templates.publish`.

Field names are camelCase (`replyTo`, `scheduledAt`, `hasMore`); the SDK converts to and from the API's snake_case.
Your own data is never rewritten: contact `properties`, email `headers`, template `variables`, segment `filter` and
event `payload` keep their keys exactly as you send them.

Secrets stay out of logs: `console.log`, `util.inspect` and `JSON.stringify` (and so JSON loggers) never show the
client's API key, and show a new key's `token` (`apiKeys.create`) and a webhook's `signingSecret` (`webhooks.create`,
`webhooks.rotateSecret`) as `"[redacted]"`. Read the field to get the real value, and store it when you get it: it is
not returned again. To serialize the whole object with the secret (to hand it on, say), copy it first:

```ts
const { data, error } = await isent.apiKeys.create({ name: "CI" });
if (error) throw error;
await vault.put("isent-ci", data.token); // the real token
JSON.stringify(data); // {"object":"api_key",...,"token":"[redacted]"}
JSON.stringify({ ...data }); // the copy is a plain object: the real token
```

Attachment errors and SDK-owned attachment values (`attachmentFromUrl(url)` and `encodeAttachment(...)`) show only a
URL's origin (omitting user info, path, query and fragment) and redact URL-derived filenames (`"[from-url]"`) and
inline base64 content in `console.log`, `util.inspect` and `Deno.inspect`, so signed or path-token URL credentials stay
out of logs too. Caller-owned plain input objects (`{ url: "https://..." }`, `SendEmailParams`) and serialized wire
JSON payloads retain their literal fields; build URL attachments with `attachmentFromUrl(url)` or avoid logging raw
input/wire payloads when URLs carry credentials.

## Errors

Every method resolves to `{ data, error, headers }`: exactly one of `data` and `error` is set.

```ts
const { data, error, headers } = await isent.domains.get("dom_123");
if (error) {
  if (error.name === "not_found") return null;
  throw error; // an IsentError
}
console.log(headers["ratelimit-remaining"]);
```

`error` is an `IsentError` with:

- `name`: the API's error name (`validation_error`, `invalid_from_address`, `rate_limit_exceeded`, ...), or one of
  the client's own: `network_error`, `timeout`, `aborted`, `invalid_attachment`, `unknown_error`, and
  `missing_api_key` (thrown by the constructor);
- `statusCode`: the HTTP status, or `null` when no response arrived;
- `requestId`: the request id from the response headers, for support;
- `message`: a readable explanation. Branch on `name`, not on `message`.

An id that is empty, `.` or `..` answers `validation_error` with `statusCode: null` and nothing is sent: once the URL
is normalised it would reach another endpoint. The client never follows a redirect (the API key would go along): a
3xx answer is an `unknown_error` with its status.

Prefer exceptions? Pass `throwOnError: true` and `data` is always set:

```ts
const isent = new Isent(apiKey, { throwOnError: true });
try {
  const { data } = await isent.emails.send(email);
} catch (error) {
  if (error instanceof IsentError && error.name === "daily_quota_exceeded") {
    // ...
  }
}
```

## Retries and timeouts

Requests that are safe to repeat are retried, up to `maxRetries` (default 2) times:

- `GET` requests, and the sends that carry an idempotency key (`emails.send`, `emails.batch`, `events.send`);
- on `429`, `5xx` (except `501`), network errors and timeouts;
- after `retry-after` when the API sends it, in seconds or as an HTTP date read as GMT whatever your time zone (a wait
  over 60 s is not waited for: the error is returned), otherwise after an exponential backoff with full jitter (0.5 s,
  1 s, 2 s, ..., capped at 8 s).

Other requests are sent once. Each attempt times out after `timeout` (default 30 s). Pass an `AbortSignal` to cancel
a request and its retries:

```ts
await isent.emails.list({}, { signal: AbortSignal.timeout(5_000) });
```

## Idempotency

`emails.send`, `emails.batch` and `events.send` always carry an `Idempotency-Key` (a UUID v7 by default), reused on
every retry, so a retried send is sent once. To make a retry from your side safe too (a queue, a later process), pass
your own key:

```ts
const { data, error, headers } = await isent.emails.send(receipt, { idempotencyKey: `receipt-${order.id}` });
if (error) throw error;
headers["idempotent-replayed"]; // "true" when the API returned the first response again
```

Only a key passed to the call (`idempotencyKey`, or an `Idempotency-Key` in that call's `headers`) replaces the
generated one, and a blank key counts as none. An `Idempotency-Key` in the client's `headers` is never sent, since one
fixed key would turn every later send into a replay of the first, and no other operation gets a key (not even one
passed to the call). The key is sent once.

## Pagination

Paginated lists (`emails`, `contacts`, `broadcasts`, `suppressions`, `webhooks.deliveries`) return one page:

```ts
const { data, error } = await isent.contacts.list({ limit: 100 });
if (error) throw error;
data.hasMore; // pass the last id as `after` for the next page
```

Or iterate over every item; pages are fetched as you go:

```ts
for await (const contact of isent.contacts.iterate({ segmentId: "seg_123" })) {
  console.log(contact.email);
}
```

## Received mail

Use a live full-access key to read inbound messages. Treat message content, filenames and bytes as untrusted.

```ts
for await (const message of isent.receivedEmails.iterate({ recipient: "support@example.com" })) {
  const { data, error } = await isent.receivedEmails.get(message.id);
  if (error) throw error;
  const file = data.attachments.find((item) => item.available && item.id);
  if (file?.id) {
    const result = await isent.receivedEmails.attachments.download(message.id, file.id);
    if (result.error) throw result.error;
    console.log(result.data.byteLength); // Uint8Array containing the original bytes
  }
}
```

Use `isent.receivedEmails.list({ query, recipient, domainId, limit, after })` for one page.
Header names in `data.headers` retain their original spelling.

## Sandbox previews

Use a test key without domain restrictions to render a message and receive one unsigned webhook sample.
The simulator sends no mail.

```ts
const { data, error } = await isent.emails.simulate({
  from: "team@example.com",
  to: "reader@example.com",
  subject: "Welcome",
  text: "Your account is ready.",
  event: "email.delivered",
});
if (error) throw error;
console.log(data.preview.subject, data.event.type);
```

## Attachments

Give each attachment `content`, a file `path` or a `url`; the SDK encodes it to base64 before sending.

```ts
await isent.emails.send({
  from: "Acme <billing@mail.acme.com>",
  to: "amira@example.com",
  subject: "Your invoice",
  text: "Attached.",
  attachments: [
    { filename: "invoice.pdf", content: pdfBytes }, // Uint8Array, Buffer, ArrayBuffer, Blob, or base64 text
    { content: fileFromAForm }, // a File: its name and type are used
    { path: "./terms.pdf" }, // read from disk (Node.js, Bun and Deno)
    { url: "https://cdn.acme.com/logo.png" }, // downloaded now, with its content-type
  ],
});
```

For an inline image, pair `html: '<img src="cid:logo">'` with
`attachments: [{ filename: "logo.png", content: imageBytes, contentId: "logo" }]`.
Use a unique bare ID per attachment, without angle brackets or the `cid:` prefix.
Nodemailer accepts the same ID in its `cid` field.

The filename defaults to the file's or URL's last segment and the MIME type to the Blob's or the response's (the API
otherwise infers it from the extension). Attachments total at most 3 MB and are not allowed in batches. A file that
cannot be read or fetched answers an `invalid_attachment` error without sending. A `url` must be `http` or `https`;
the download follows up to 10 redirects, only to `http` or `https` and never from `https` to `http`, and stops past
3 MB. Downloads honour the request's
`signal` and `timeout` (per download, default the client's): an abort or a slow host answers `aborted` or `timeout`,
as the request itself would, and nothing is sent. Only pass `path` or `url` from sources your application trusts; for
caller-supplied files, validate the bytes yourself and pass `content`. `path` needs a file system: on
Workers and other edge runtimes, read the bytes yourself and pass `content`.

`encodeAttachment(attachment)` and `toBase64(content)` are exported for your own use.

## React Email

Install `@react-email/render` (and React), then import from `isent/react`: the same client, with `react` on
`emails.send` and `emails.batch`.

```tsx
import { Isent } from "@isent/isent/react";
import { WelcomeEmail } from "./emails/welcome";

const isent = new Isent();
await isent.emails.send({
  from: "Acme <hello@mail.acme.com>",
  to: "amira@example.com",
  subject: "Welcome to Acme",
  react: <WelcomeEmail name="Amira" />,
});
```

`react` is rendered to `html`, and to `text` unless you pass one. The core `isent` entry never loads React.

## Nodemailer

Already sending with [Nodemailer](https://nodemailer.com)? Swap the SMTP transport for `isent/nodemailer` and keep
your `sendMail` calls. Nodemailer is an optional peer dependency (6.9 or later); the core `isent` entry never loads
this subpath.

```ts
import nodemailer from "nodemailer";
import { isentTransport, type IsentMailOptions } from "@isent/isent/nodemailer";

const transporter = nodemailer.createTransport(isentTransport({ apiKey: process.env.ISENT_API_KEY }));

const isent: IsentMailOptions = { tags: [{ name: "kind", value: "invoice" }], scheduledAt: "in 1 hour" }; // optional
const message = {
  from: "Acme <billing@mail.acme.com>",
  to: "amira@example.com",
  subject: "Your invoice",
  html: "<p>Attached.</p>",
  attachments: [{ path: "./invoice.pdf" }],
  isent,
};
const info = await transporter.sendMail(message);
info.messageId; // the isent email id
```

`from`, `to`, `cc`, `bcc`, `replyTo` (strings, lists or `{ name, address }`), `subject`, `text`, `html`,
`attachments` (`content`, `path` or `href`, read by Nodemailer) and `headers` (with `inReplyTo`, `references` and
`list`) map to `emails.send`. The `isent` field takes `tags`, `scheduledAt`, `template` and your own
`idempotencyKey`; `@types/nodemailer` does not know it, so pass a message built beforehand, as above, rather than an
object literal (which TypeScript checks for unknown fields). `isentTransport` takes the client options (`baseUrl`, `timeout`, ...) or an existing `client`. A
failed send rejects with the `IsentError`.

## Webhooks

isent signs webhooks with [Standard Webhooks](https://www.standardwebhooks.com). Verify each request with the raw
body (not parsed and re-serialized JSON) and your endpoint's `whsec_` signing secret. `verifyWebhook` returns the
typed event, or throws a `WebhookVerificationError` with a `reason` (`invalid_signature`, `timestamp_too_old`, ...).
`isent/webhooks` loads nothing else from the SDK.

```ts
import { verifyWebhook, type WebhookEvent } from "@isent/isent/webhooks";

function handle(event: WebhookEvent) {
  switch (event.type) {
    case "email.bounced":
      return suppress(event.data.to, event.data.event.bounceType);
    case "contact.created":
      return welcome(event.data.email);
  }
}
```

Deliveries are retried; deduplicate on the `webhook-id` header, which is the same on every retry and replay.

### Node.js (Express)

```ts
import express from "express";
import { verifyWebhook } from "@isent/isent/webhooks";

const app = express();
app.post("/webhooks/isent", express.raw({ type: "application/json" }), async (req, res) => {
  try {
    const event = await verifyWebhook({ payload: req.body, headers: req.headers, secret: process.env.ISENT_WEBHOOK_SECRET! });
    await handle(event);
    res.sendStatus(204);
  } catch {
    res.sendStatus(400);
  }
});
```

### Next.js (App Router)

```ts
// app/api/webhooks/isent/route.ts
import { verifyWebhook } from "@isent/isent/webhooks";

export async function POST(request: Request) {
  const payload = await request.text();
  try {
    const event = await verifyWebhook({ payload, headers: request.headers, secret: process.env.ISENT_WEBHOOK_SECRET! });
    await handle(event);
    return new Response(null, { status: 204 });
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }
}
```

### Hono

```ts
import { Hono } from "hono";
import { verifyWebhook } from "@isent/isent/webhooks";

const app = new Hono<{ Bindings: { ISENT_WEBHOOK_SECRET: string } }>();
app.post("/webhooks/isent", async (c) => {
  try {
    const event = await verifyWebhook({ payload: await c.req.text(), headers: c.req.raw.headers, secret: c.env.ISENT_WEBHOOK_SECRET });
    await handle(event);
    return c.body(null, 204);
  } catch {
    return c.text("Invalid signature", 400);
  }
});
```

### Cloudflare Workers

```ts
import { verifyWebhook } from "@isent/isent/webhooks";

export default {
  async fetch(request: Request, env: { ISENT_WEBHOOK_SECRET: string }): Promise<Response> {
    try {
      const event = await verifyWebhook({ payload: await request.text(), headers: request.headers, secret: env.ISENT_WEBHOOK_SECRET });
      await handle(event);
      return new Response(null, { status: 204 });
    } catch {
      return new Response("Invalid signature", { status: 400 });
    }
  },
};
```

To test your handler, sign a payload yourself with `signWebhook({ id, timestamp, payload, secret })`.

## Raw requests

`isent.request` calls any operation by method and path with the API's own JSON (snake_case) in and out, through the
same retries, idempotency keys, timeout and errors. Nothing is converted and attachments are not encoded. It is meant
for generic tools (the MCP server uses it); prefer the resources.

```ts
const { data } = await isent.request({ method: "POST", path: "/emails", body: { from, to, subject, text }, idempotent: true });
```

## License

MIT
