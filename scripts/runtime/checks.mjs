// The runtime smoke checks, shared by every runtime: plain ESM with no Node APIs, so Workers can run it too.
// `sdk` is the built package (`@isent/isent` and its webhook exports); `baseUrl` points at mock-api.mjs.

function assert(condition, message) {
  if (!condition) throw new Error(`check failed: ${message}`);
}

/** `filePath`: a file holding "hello", on runtimes with a file system; leave it out elsewhere (Workers). */
export async function runChecks(sdk, baseUrl, apiKey, filePath) {
  const { Isent, IsentError, verifyWebhook, signWebhook, VERSION } = sdk;
  const passed = [];
  const check = async (name, fn) => {
    await fn();
    passed.push(name);
  };
  const isent = new Isent(apiKey, { baseUrl, maxRetries: 2 });

  await check("version", () => assert(typeof VERSION === "string", "VERSION is exported"));

  await check("emails.send (snake_case body, idempotency key, attachments)", async () => {
    const params = {
      from: "Acme <hello@mail.acme.com>",
      to: "amira@example.com",
      subject: "Runtime smoke",
      text: "Hi",
      replyTo: ["support@acme.com"],
      headers: { "X-Entity_Ref": "1" },
      attachments: [{ filename: "hello.txt", content: new Uint8Array([104, 101, 108, 108, 111]) }],
    };
    const first = await isent.emails.send(params, { idempotencyKey: "runtime-1" });
    assert(first.error === null && first.data.id === "em_1", `send: ${first.error?.message}`);
    const replay = await isent.emails.send(params, { idempotencyKey: "runtime-1" });
    assert(replay.headers["idempotent-replayed"] === "true", "replay header");
  });

  await check("generated Idempotency-Key (UUID v7 from Web Crypto, never Math.random)", async () => {
    const random = Math.random;
    Math.random = () => {
      throw new Error("Math.random was called");
    };
    try {
      const sent = await isent.emails.send({
        from: "Acme <hello@mail.acme.com>",
        to: "amira@example.com",
        subject: "Runtime smoke",
        text: "Hi",
        replyTo: ["support@acme.com"],
        headers: { "X-Entity_Ref": "1" },
        attachments: [{ filename: "hello.txt", content: new Uint8Array([104, 101, 108, 108, 111]) }],
      });
      assert(sent.error === null, `send without a key: ${sent.error?.message}`);
      assert(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(sdk.uuidv7()), "uuidv7()");
    } finally {
      Math.random = random;
    }
  });

  await check(filePath ? "attachment from a file path" : "attachment from a file path fails clearly without a file system", async () => {
    const params = {
      from: "Acme <hello@mail.acme.com>",
      to: "amira@example.com",
      subject: "Runtime smoke",
      text: "Hi",
      replyTo: ["support@acme.com"],
      headers: { "X-Entity_Ref": "1" },
      attachments: [{ path: filePath ?? "/tmp/hello.txt" }],
    };
    const { data, error } = await isent.emails.send(params);
    if (filePath) assert(!error && data.id === "em_1", `path attachment: ${error?.message}`);
    else assert(error?.name === "invalid_attachment" && error.message.includes("Node.js, Bun or Deno"), `no fs: ${error?.message}`);
  });

  await check("emails.get (camelCase, user data kept)", async () => {
    const { data, error } = await isent.emails.get("em_1");
    assert(!error, error?.message);
    assert(data.lastEvent === "delivered" && data.replyTo.length === 0, "camelCase fields");
    assert(data.events[0].occurredAt && data.events[0].data.smtp_response === "250 OK", "event data kept as sent");
  });

  await check("contacts.iterate (pagination)", async () => {
    const ids = [];
    for await (const contact of isent.contacts.iterate({ limit: 2 })) ids.push(contact.id);
    assert(ids.join() === "con_3,con_2,con_1", `pages: ${ids.join()}`);
  });

  await check("retries a GET after 503", async () => {
    const { error } = await isent.domains.list();
    assert(!error, `retry: ${error?.message}`);
  });

  await check("errors (IsentError, throwOnError)", async () => {
    const { error } = await isent.domains.create({ name: "mail.acme.com" });
    assert(
      error instanceof IsentError && error.name === "conflict" && error.statusCode === 409 && error.requestId === "req_runtime",
      "error result",
    );
    const throwing = new Isent(apiKey, { baseUrl, throwOnError: true });
    let thrown;
    try {
      await throwing.domains.create({ name: "mail.acme.com" });
    } catch (e) {
      thrown = e;
    }
    assert(thrown instanceof IsentError && thrown.name === "conflict", "throwOnError");
  });

  await check("@isent/isent/webhooks (sign and verify)", async () => {
    const secret = "whsec_aXNlbnQgdGVzdCB2ZWN0b3JzLCBub3QgYSByZWFsIHNlY3JldA==";
    const payload = JSON.stringify({ type: "email.sent", created_at: "t", data: { email_id: "em_1" } });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = await signWebhook({ id: "msg_1", timestamp, payload, secret });
    const event = await verifyWebhook({
      payload,
      secret,
      headers: { "webhook-id": "msg_1", "webhook-timestamp": String(timestamp), "webhook-signature": signature },
    });
    assert(event.type === "email.sent" && event.data.emailId === "em_1", "verified event");
    let reason;
    try {
      await verifyWebhook({
        payload: `${payload} `,
        secret,
        headers: { "webhook-id": "msg_1", "webhook-timestamp": String(timestamp), "webhook-signature": signature },
      });
    } catch (e) {
      reason = e.reason;
    }
    assert(reason === "invalid_signature", "tampered payload rejected");
  });

  return passed;
}
