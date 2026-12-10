import { describe, expectTypeOf, it } from "vitest";
import {
  type Attachment,
  type BatchEmailParams,
  type Contact,
  type Domain,
  type ErrorResponse,
  Isent,
  type IsentError,
  type IsentErrorName,
  type IsentResponse,
  type SendEmailParams,
  type SuccessResponse,
} from "../src/index";
import { verifyWebhook, type WebhookEvent, type WebhookEventOf } from "../src/webhooks/index";

describe("results", () => {
  it("resolve { data, error } unions by default", async () => {
    const isent = new Isent("is_test_key");
    const result = await isent.domains.get("dom_1");
    expectTypeOf(result).toEqualTypeOf<IsentResponse<Domain>>();
    if (result.error) {
      expectTypeOf(result).toEqualTypeOf<ErrorResponse>();
      expectTypeOf(result.data).toBeNull();
      expectTypeOf(result.error.name).toEqualTypeOf<IsentErrorName>();
      expectTypeOf(result.error.statusCode).toEqualTypeOf<number | null>();
    } else {
      expectTypeOf(result.data).toEqualTypeOf<Domain>();
      expectTypeOf(result.headers).toEqualTypeOf<Record<string, string>>();
    }
  });

  it("are always data with throwOnError: true", async () => {
    const isent = new Isent("is_test_key", { throwOnError: true });
    expectTypeOf(isent).toEqualTypeOf<Isent<true>>();
    const result = await isent.contacts.get("con_1");
    expectTypeOf(result).toEqualTypeOf<SuccessResponse<Contact>>();
    expectTypeOf(result.data.properties).toEqualTypeOf<Record<string, string | number | boolean | null>>();
    expectTypeOf(result.error).toBeNull();
  });

  it("stay unions with throwOnError: false", async () => {
    const isent = new Isent("is_test_key", { throwOnError: false });
    const { data } = await isent.domains.list();
    expectTypeOf(data).toEqualTypeOf<{ object: "list"; hasMore: boolean; data: Domain[] } | null>();
  });

  it("camelCase every response field", async () => {
    const isent = new Isent("is_test_key", { throwOnError: true });
    const { data } = await isent.emails.get("em_1");
    expectTypeOf(data.replyTo).toEqualTypeOf<string[]>();
    expectTypeOf(data.scheduledAt).toEqualTypeOf<string | null>();
    expectTypeOf(data.events[0]!.occurredAt).toBeString();
    expectTypeOf(data.events[0]!.data).toEqualTypeOf<Record<string, unknown>>();
    expectTypeOf(data).not.toHaveProperty("reply_to");
  });

  it("type the error class", () => {
    expectTypeOf<IsentError["name"]>().toEqualTypeOf<IsentErrorName>();
    expectTypeOf<"invalid_attachment">().toExtend<IsentErrorName>();
    expectTypeOf<"timeout">().toExtend<IsentErrorName>();
  });

  it("iterate yields items", () => {
    const isent = new Isent("is_test_key");
    expectTypeOf(isent.contacts.iterate()).toEqualTypeOf<AsyncGenerator<Contact, void, undefined>>();
  });
});

describe("params", () => {
  it("take exactly one attachment source", () => {
    expectTypeOf<{ content: Uint8Array; filename: string }>().toExtend<Attachment>();
    expectTypeOf<{ path: string }>().toExtend<Attachment>();
    expectTypeOf<{ url: URL }>().toExtend<Attachment>();
    expectTypeOf<{ path: string; url: string }>().not.toExtend<Attachment>();
    expectTypeOf<{ filename: string }>().not.toExtend<Attachment>();
  });

  it("reject snake_case and unknown keys", () => {
    const isent = new Isent("is_test_key");
    // @ts-expect-error reply_to is replyTo in the SDK
    void isent.emails.send({ from: "a", to: "b", subject: "c", text: "d", reply_to: "e" });
    // @ts-expect-error batches have no attachments
    void isent.emails.batch([{ to: "b", attachments: [] }]);
    // @ts-expect-error nor scheduling
    void isent.emails.batch([{ to: "b", scheduledAt: "in 1 hour" }]);
    const single: SendEmailParams = { to: "b", attachments: [{ path: "a.pdf" }] };
    const scheduled = { to: "b", scheduledAt: new Date() };
    // @ts-expect-error not through a variable of the single-send type either
    void isent.emails.batch([single]);
    // @ts-expect-error nor an untyped one
    void isent.emails.batch([scheduled]);
    expectTypeOf<{ to: string; subject: string }>().toExtend<BatchEmailParams>();
    // @ts-expect-error not an event type
    void isent.webhooks.create({ url: "https://x.dev", events: ["email.unknown"] });
  });
});

describe("webhook events", () => {
  it("narrow on type", async () => {
    const event = await verifyWebhook({ payload: "", headers: {}, secret: "" });
    expectTypeOf(event).toEqualTypeOf<WebhookEvent>();
    if (event.type === "email.bounced") {
      expectTypeOf(event).toEqualTypeOf<WebhookEventOf<"email.bounced">>();
      expectTypeOf(event.data.emailId).toBeString();
      expectTypeOf(event.data.event.bounceType).toEqualTypeOf<string | undefined>();
    }
    if (event.type === "email.received") {
      expectTypeOf(event.data.inboxId).toEqualTypeOf<string | null>();
      expectTypeOf(event.data.attachments[0]!.contentType).toBeString();
      expectTypeOf(event.data).not.toHaveProperty("tags");
    }
    if (event.type === "contact.updated") {
      expectTypeOf(event.data.firstName).toEqualTypeOf<string | null>();
    }
    if (event.type === "domain.created") {
      expectTypeOf(event.data.status).toEqualTypeOf<"not_started" | "pending" | "verified" | "temporary_failure" | "failed">();
    }
    expectTypeOf(event.createdAt).toBeString();
  });
});
