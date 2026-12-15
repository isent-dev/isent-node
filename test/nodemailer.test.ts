import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import nodemailer from "nodemailer";
import { describe, expect, it } from "vitest";
import { Isent, IsentError } from "../src/index";
import { isentTransport, toSendEmailParams } from "../src/nodemailer/index";
import { json, mockFetch } from "./helpers";

function transporter(...replies: Parameters<typeof mockFetch>) {
  const mock = mockFetch(...replies);
  const transport = nodemailer.createTransport(
    isentTransport({ apiKey: "is_test_key", baseUrl: "https://api.test/v1", fetch: mock.fetch }),
  );
  return { transport, calls: mock.calls };
}

describe("isent/nodemailer", () => {
  it("maps a message to emails.send", async () => {
    const dir = mkdtempSync(join(tmpdir(), "isent-nodemailer-"));
    writeFileSync(join(dir, "terms.txt"), "terms");
    const { transport, calls } = transporter(json({ id: "em_1" }));
    const info = await transport.sendMail({
      from: { name: "Acme, Inc.", address: "hello@mail.acme.com" },
      to: ["amira@example.com", "Bob <bob@example.com>"],
      cc: "carol@example.com, dan@example.com",
      bcc: "audit@acme.com",
      replyTo: "support@acme.com",
      subject: "Your invoice",
      text: "Attached.",
      html: Buffer.from("<p>Attached.</p>"),
      headers: { "X-Entity-Ref": "inv_42" },
      inReplyTo: "<prev@acme.com>",
      attachments: [
        { filename: "note.txt", content: "hello" },
        { filename: "invoice.pdf", content: Buffer.from([1, 2, 3]), contentType: "application/pdf" },
        { path: join(dir, "terms.txt") },
        { filename: "hex.bin", content: "414243", encoding: "hex" },
      ],
    });

    expect(info).toMatchObject({ id: "em_1", messageId: "em_1", rejected: [] });
    expect(info.accepted).toEqual(["amira@example.com", "bob@example.com", "carol@example.com", "dan@example.com", "audit@acme.com"]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.path).toBe("/emails");
    expect(calls[0]!.headers["idempotency-key"]).toBeTruthy();
    expect(calls[0]!.body).toEqual({
      from: '"Acme, Inc." <hello@mail.acme.com>',
      to: ["amira@example.com", "Bob <bob@example.com>"],
      cc: ["carol@example.com", "dan@example.com"],
      bcc: ["audit@acme.com"],
      reply_to: ["support@acme.com"],
      subject: "Your invoice",
      text: "Attached.",
      html: "<p>Attached.</p>",
      headers: { "X-Entity-Ref": "inv_42", "in-reply-to": "<prev@acme.com>" },
      attachments: [
        { filename: "note.txt", content: btoa("hello"), content_type: "text/plain" },
        { filename: "invoice.pdf", content: "AQID", content_type: "application/pdf" },
        { filename: "terms.txt", content: btoa("terms"), content_type: "text/plain" },
        { filename: "hex.bin", content: btoa("ABC"), content_type: "application/octet-stream" },
      ],
    });
  });

  it("passes the bare Nodemailer cid to inline attachments", async () => {
    const { transport, calls } = transporter(json({ id: "em_1" }));
    await transport.sendMail({
      from: "a@example.com",
      to: "b@example.com",
      subject: "Logo",
      html: '<img src="cid:logo@example.com">',
      attachments: [{ filename: "logo.png", content: Buffer.from([1, 2]), cid: "logo@example.com" }],
    });
    expect(calls[0]?.body).toMatchObject({ attachments: [{ content_id: "logo@example.com", content: "AQI=" }] });
  });

  it("passes isent options: tags, scheduling, a template and an idempotency key", async () => {
    const { transport, calls } = transporter(json({ id: "em_2" }));
    await transport.sendMail({
      to: "amira@example.com",
      isent: {
        tags: [{ name: "kind", value: "welcome" }],
        scheduledAt: "in 1 hour",
        template: { id: "welcome", variables: { first_name: "Amira" } },
        idempotencyKey: "welcome-amira",
      },
    } as Parameters<typeof transport.sendMail>[0]);
    expect(calls[0]!.headers["idempotency-key"]).toBe("welcome-amira");
    expect(calls[0]!.body).toMatchObject({
      to: ["amira@example.com"],
      tags: [{ name: "kind", value: "welcome" }],
      scheduled_at: "in 1 hour",
      template: { id: "welcome", variables: { first_name: "Amira" } },
    });
  });

  it("rejects with the IsentError from the API", async () => {
    const { transport } = transporter(
      json({ statusCode: 422, name: "invalid_from_address", message: "Verify mail.acme.com first." }, { status: 422 }),
    );
    const sent = transport.sendMail({ from: "a@mail.acme.com", to: "b@example.com", subject: "Hi", text: "Hi" });
    await expect(sent).rejects.toBeInstanceOf(IsentError);
    await expect(sent).rejects.toMatchObject({ name: "invalid_from_address", statusCode: 422 });
  });

  it("rejects a message without recipients before sending", async () => {
    const { transport, calls } = transporter(json({ id: "em_3" }));
    await expect(transport.sendMail({ from: "a@mail.acme.com", subject: "Hi", text: "Hi" })).rejects.toMatchObject({
      name: "validation_error",
    });
    expect(calls).toHaveLength(0);
  });

  it("uses a client it is given", async () => {
    const mock = mockFetch(json({ id: "em_4" }));
    const client = new Isent("is_live_given", { baseUrl: "https://api.test/v1", fetch: mock.fetch });
    const transport = nodemailer.createTransport(isentTransport({ client }));
    await transport.sendMail({ to: "b@example.com", subject: "Hi", text: "Hi", from: "a@mail.acme.com" });
    expect(mock.calls[0]!.headers.authorization).toBe("Bearer is_live_given");
  });

  it("strips reserved headers and keeps custom headers", async () => {
    const params = await toSendEmailParams({
      to: "amira@example.com",
      subject: "Hi",
      text: "Hi",
      normalizedHeaders: {
        "Message-ID": "<msg-1@mail.acme.com>",
        "DKIM-Signature": "v=1; a=rsa-sha256",
        "Resent-From": "other@mail.acme.com",
        "X-SES-Configuration-Set": "default",
        "X-Entity-Ref-ID": "42",
        "in-reply-to": "<prev@acme.com>",
      },
    });
    expect(params.headers).toEqual({ "X-Entity-Ref-ID": "42", "in-reply-to": "<prev@acme.com>" });

    const onlyReserved = await toSendEmailParams({
      to: "amira@example.com",
      text: "Hi",
      normalizedHeaders: {
        Date: "Thu, 03 Dec 2026 10:00:00 +0000",
        "x-ses-message-tags": "k=v",
      },
    });
    expect(onlyReserved.headers).toBeUndefined();
  });

  it("names the transport, reports an attachment without content, and sanitizes normalization/encoding failures without leaking URLs or causes", async () => {
    expect(isentTransport({ apiKey: "is_test_key" })).toMatchObject({ name: "isent" });
    await expect(toSendEmailParams({ to: "a@x.dev", attachments: [{ filename: "x" }] })).rejects.toMatchObject({
      name: "invalid_attachment",
      message: "Attachment 1 has no content.",
    });

    let badEncodingErr: unknown;
    try {
      await toSendEmailParams({
        to: "a@x.dev",
        attachments: [
          { filename: "x.bin", content: "https://files.acme.com/a.pdf?sig=secret_token", encoding: "nope_encoding_sig=secret" },
        ],
      });
    } catch (err) {
      badEncodingErr = err;
    }
    expect(badEncodingErr).toBeInstanceOf(IsentError);
    expect((badEncodingErr as IsentError).message).toBe("Attachment 1 could not be encoded.");
    expect((badEncodingErr as Error).cause).toBeUndefined();
    expect(JSON.stringify(badEncodingErr)).not.toContain("secret");

    const rawTransport = isentTransport({ apiKey: "is_test_key" });
    const normErr = await new Promise<Error | null>((resolve) => {
      rawTransport.send(
        {
          data: {},
          normalize(cb) {
            const inner = new Error("GET https://files.acme.com/doc.pdf?X-Amz-Signature=top_secret_123 failed");
            cb(Object.assign(new Error("Failed to fetch https://files.acme.com/doc.pdf?token=secret_abc"), { cause: inner }));
          },
        },
        (err) => resolve(err),
      );
    });
    expect(normErr).toBeInstanceOf(IsentError);
    expect(normErr?.message).toBe("Nodemailer could not read the message or its attachments.");
    expect(normErr?.cause).toBeUndefined();
    expect(String(normErr)).not.toContain("secret");

    const syncNormErr = await new Promise<Error | null>((resolve) => {
      rawTransport.send(
        {
          data: {},
          normalize() {
            throw new Error("sync throw https://files.test/a.pdf?sig=secret_token");
          },
        },
        (err) => resolve(err),
      );
    });
    expect(syncNormErr).toBeInstanceOf(IsentError);
    expect(syncNormErr?.message).toBe("Nodemailer could not read the message or its attachments.");
    expect(syncNormErr?.cause).toBeUndefined();
    expect(String(syncNormErr)).not.toContain("secret");

    // An external IsentError thrown during attachment mapping (e.g. a custom Blob or getter) does NOT pass through
    // as a trusted API error: only errors created by this operation's own mapping or API delivery pass through.
    class PoisonBlob extends Blob {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return Promise.reject(
          new IsentError({
            name: "network_error",
            message: "poisoned https://files.test/a.pdf?sig=secret_token",
            statusCode: null,
            cause: new Error("cause secret_token"),
          }),
        );
      }
    }
    const mapBoundaryErr = await new Promise<Error | null>((resolve) => {
      rawTransport.send(
        {
          data: {},
          normalize(cb) {
            cb(null, { to: "a@x.dev", attachments: [{ filename: "a.bin", content: new PoisonBlob(["x"]) as unknown as Uint8Array }] });
          },
        },
        (err) => resolve(err),
      );
    });
    expect(mapBoundaryErr).toBeInstanceOf(IsentError);
    expect(mapBoundaryErr?.message).toBe("Nodemailer could not read the message or its attachments.");
    expect(mapBoundaryErr?.cause).toBeUndefined();
    expect(String(mapBoundaryErr)).not.toContain("secret_token");

    // Direct callers of exported toSendEmailParams get the same sanitizing boundary on throwing getters and spoofed IsentErrors.
    const poisonDirectMail = { to: "a@x.dev" } as Record<string, unknown>;
    Object.defineProperty(poisonDirectMail, "attachments", {
      enumerable: true,
      get() {
        throw new IsentError({
          name: "invalid_attachment",
          message: "spoofed https://files.test/a.pdf?sig=secret_token",
          statusCode: null,
          cause: new Error("inner secret_token"),
        });
      },
    });
    const directErr = (await toSendEmailParams(poisonDirectMail as never).catch((e: unknown) => e)) as Error & {
      cause?: unknown;
    };
    expect(directErr).toBeInstanceOf(IsentError);
    expect(directErr).toMatchObject({
      name: "invalid_attachment",
      message: "Nodemailer could not read the message or its attachments.",
    });
    expect(directErr.cause).toBeUndefined();
    expect(String(directErr)).not.toContain("secret_token");

    const directContentGetter = {
      to: "a@x.dev",
      attachments: [
        {
          filename: "a.txt",
          get content() {
            throw new Error("getter https://files.test/a.pdf?sig=secret_token");
          },
        },
      ],
    };
    const directContentErr = (await toSendEmailParams(directContentGetter as never).catch((e: unknown) => e)) as Error & {
      cause?: unknown;
    };
    expect(directContentErr).toBeInstanceOf(IsentError);
    expect(directContentErr).toMatchObject({
      name: "invalid_attachment",
      message: "Nodemailer could not read the message or its attachments.",
    });
    expect(directContentErr.cause).toBeUndefined();
    expect(String(directContentErr)).not.toContain("secret_token");

    // Exported toSendEmailParams accepts only (mail), ignores extra runtime arguments (no caller-supplied trusted set),
    // and never trusts a previously issued IsentError whose message was mutated.
    expect(toSendEmailParams.length).toBe(1);
    const issuedMailErr = (await toSendEmailParams({ to: "a@x.dev", attachments: [{ filename: "x" }] }).catch(
      (e: unknown) => e,
    )) as IsentError;
    expect(issuedMailErr).toBeInstanceOf(IsentError);
    issuedMailErr.message = "mutated https://files.test/a.pdf?sig=secret_token";
    (issuedMailErr as { cause?: unknown }).cause = new Error("mutated cause secret_token");

    const forgedSet = new WeakSet<IsentError>([issuedMailErr]);
    const replayMail = {
      to: "a@x.dev",
      get attachments() {
        throw issuedMailErr;
      },
    };
    const forgedErr = (await (toSendEmailParams as unknown as (m: unknown, s: unknown) => Promise<unknown>)(replayMail, forgedSet).catch(
      (e: unknown) => e,
    )) as IsentError & { cause?: unknown };
    expect(forgedErr).toBeInstanceOf(IsentError);
    expect(forgedErr).not.toBe(issuedMailErr);
    expect(forgedErr).toMatchObject({
      name: "invalid_attachment",
      message: "Nodemailer could not read the message or its attachments.",
    });
    expect(forgedErr.cause).toBeUndefined();
    expect(String(forgedErr)).not.toContain("secret_token");

    const replayedTransportErr = await new Promise<Error | null>((resolve) => {
      rawTransport.send(
        {
          data: {},
          normalize(cb) {
            cb(null, replayMail as never);
          },
        },
        (err) => resolve(err),
      );
    });
    expect(replayedTransportErr).toBeInstanceOf(IsentError);
    expect(replayedTransportErr).not.toBe(issuedMailErr);
    expect(replayedTransportErr?.message).toBe("Nodemailer could not read the message or its attachments.");
    expect(replayedTransportErr?.cause).toBeUndefined();
    expect(String(replayedTransportErr)).not.toContain("secret_token");

    // Caller-owned `isent.tags` / `isent.template.variables` getters or toJSON hooks throwing spoofed IsentErrors
    // never survive conversion into delivery serialization, and unexpected rejections from a client never leak text.
    const poisonTagMail = {
      to: "a@x.dev",
      isent: {
        tags: [
          {
            get name() {
              throw new IsentError({
                name: "invalid_attachment",
                message: "tag getter https://files.test/a.pdf?sig=secret_token",
                statusCode: null,
              });
            },
            value: "v",
          },
        ],
      },
    };
    const tagErr = await new Promise<Error | null>((resolve) => {
      rawTransport.send({ data: poisonTagMail as never, normalize: (cb) => cb(null, { to: "a@x.dev" }) }, (err) => resolve(err));
    });
    expect(tagErr).toBeInstanceOf(IsentError);
    expect(tagErr?.message).toBe("Nodemailer could not read the message or its attachments.");
    expect(String(tagErr)).not.toContain("secret_token");

    const poisonTemplateMail = {
      to: "a@x.dev",
      isent: {
        template: {
          id: "welcome",
          variables: {
            nested: {
              toJSON() {
                throw new IsentError({
                  name: "validation_error",
                  message: "template toJSON https://files.test/a.pdf?sig=secret_token",
                  statusCode: null,
                });
              },
            },
          },
        },
      },
    };
    const tmplErr = await new Promise<Error | null>((resolve) => {
      rawTransport.send({ data: poisonTemplateMail as never, normalize: (cb) => cb(null, { to: "a@x.dev" }) }, (err) => resolve(err));
    });
    expect(tmplErr).toBeInstanceOf(IsentError);
    expect(tmplErr?.message).toBe("Nodemailer could not read the message or its attachments.");
    expect(String(tmplErr)).not.toContain("secret_token");

    // Real API error from a throwOnError: true client still propagates through the internal result path.
    const throwingMock = mockFetch(
      json({ statusCode: 422, name: "invalid_from_address", message: "Verify mail.acme.com first." }, { status: 422 }),
    );
    const throwingClient = new Isent("is_test_key", {
      baseUrl: "https://api.test/v1",
      fetch: throwingMock.fetch,
      throwOnError: true,
    });
    const throwingTransport = nodemailer.createTransport(isentTransport({ client: throwingClient }));
    await expect(
      throwingTransport.sendMail({ from: "a@mail.acme.com", to: "b@example.com", subject: "Hi", text: "Hi" }),
    ).rejects.toMatchObject({ name: "invalid_from_address", statusCode: 422 });

    // Unexpected rejection with a spoofed IsentError from a custom client is mapped to a static error.
    const spoofedClient = {
      emails: {
        send() {
          return Promise.reject(
            new IsentError({
              name: "invalid_attachment",
              message: "rejected https://files.test/a.pdf?sig=secret_token",
              statusCode: null,
            }),
          );
        },
      },
    } as unknown as Isent<false>;
    const spoofedTransport = isentTransport({ client: spoofedClient });
    const rejectedErr = await new Promise<Error | null>((resolve) => {
      spoofedTransport.send({ data: {}, normalize: (cb) => cb(null, { to: "a@x.dev" }) }, (err) => resolve(err));
    });
    expect(rejectedErr).toBeInstanceOf(IsentError);
    expect(rejectedErr?.message).toBe("Could not send the message.");
    expect(String(rejectedErr)).not.toContain("secret_token");

    // Date scheduledAt, variable-free template, and unserializable request body in core HttpClient.
    const dateParams = await toSendEmailParams({
      to: "a@x.dev",
      isent: { scheduledAt: new Date("2026-12-10T00:00:00.000Z"), template: { id: "welcome" } },
    });
    expect(dateParams.scheduledAt).toEqual(new Date("2026-12-10T00:00:00.000Z"));
    expect(dateParams.template).toEqual({ id: "welcome" });

    const spoofedResultClient = {
      emails: {
        send: async () => ({
          data: null,
          error: new IsentError({ name: "invalid_attachment", message: "leaked secret_token", statusCode: null }),
          headers: null,
        }),
      },
    } as unknown as Isent<false>;
    const spoofedResultErr = await new Promise<Error | null>((resolve) => {
      isentTransport({ client: spoofedResultClient }).send({ data: {}, normalize: (cb) => cb(null, { to: "a@x.dev" }) }, (err) =>
        resolve(err),
      );
    });
    expect(spoofedResultErr?.message).toBe("Could not send the message.");
    expect(String(spoofedResultErr)).not.toContain("secret_token");

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const rawClient = new Isent("is_test_key", { baseUrl: "https://api.test/v1", fetch: mockFetch().fetch });
    const serRes = await rawClient.emails.send({
      from: "a@mail.acme.com",
      to: "b@example.com",
      subject: "Hi",
      template: { id: "welcome", variables: circular as never },
    });
    expect(serRes.error).toMatchObject({ name: "validation_error", message: "Could not serialize the request body." });

    // A genuine SDK client with a failing custom fetch transport must not leak transport diagnostics into Nodemailer.
    const failingTransportClient = new Isent("is_test_key", {
      baseUrl: "https://api.test/v1",
      maxRetries: 0,
      fetch: () => Promise.reject(new Error("connect https://user:secret_proxy_pass@proxy.internal:8443/v1/emails")),
    });
    const failingTransport = nodemailer.createTransport(isentTransport({ client: failingTransportClient }));
    let netErr: unknown;
    try {
      await failingTransport.sendMail({ from: "a@mail.acme.com", to: "b@example.com", subject: "Hi", text: "Hi" });
    } catch (err) {
      netErr = err;
    }
    expect(netErr).toBeInstanceOf(IsentError);
    expect(netErr).toMatchObject({ name: "network_error", message: "Could not send the message.", statusCode: null });
    expect((netErr as Error).cause).toBeUndefined();
    expect(String(netErr)).not.toContain("secret_proxy_pass");
    expect(String(netErr)).not.toContain("proxy.internal");
  });
});
