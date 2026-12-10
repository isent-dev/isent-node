import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signWebhook, verifyWebhook, WEBHOOK_EVENT_TYPES, type WebhookEvent, WebhookVerificationError } from "../src/webhooks/index";

interface Vector {
  name: string;
  payload: string;
  headers: Record<string, string>;
  now: number;
  expect: string;
}
const vectors = JSON.parse(readFileSync(join(__dirname, "../tests/contract/webhook-vectors.json"), "utf8")) as {
  secret: string;
  tolerance: number;
  cases: Vector[];
};
const { secret } = vectors;

/** Independent of the SDK and of the generator: HMAC-SHA256 with node:crypto. */
const reference = (id: string, timestamp: string, payload: string, key = secret) =>
  createHmac("sha256", Buffer.from(key.slice("whsec_".length), "base64"))
    .update(`${id}.${timestamp}.${payload}`)
    .digest("base64");

afterEach(() => {
  vi.useRealTimers();
});

const at = (unix: number) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(unix * 1000);
};

describe("the shared test vectors", () => {
  it("are what they claim, checked with node:crypto", () => {
    for (const v of vectors.cases) {
      const id = v.headers["webhook-id"];
      const timestamp = v.headers["webhook-timestamp"];
      const signatures = (v.headers["webhook-signature"] ?? "").split(" ");
      const matches =
        id !== undefined && timestamp !== undefined && signatures.some((s) => s === `v1,${reference(id, timestamp, v.payload)}`);
      const fresh = timestamp !== undefined && Math.abs(v.now - Number(timestamp)) <= vectors.tolerance;
      expect(matches && fresh, v.name).toBe(v.expect === "valid");
      if (v.expect === "invalid_signature") expect(matches, v.name).toBe(false);
      if (v.expect.startsWith("timestamp_")) expect(matches && !fresh, v.name).toBe(true);
    }
  });

  it.each(vectors.cases.map((v) => [v.name, v] as const))("%s", async (_, v) => {
    at(v.now);
    const run = verifyWebhook({ payload: v.payload, headers: v.headers, secret, tolerance: vectors.tolerance });
    if (v.expect === "valid") {
      const event = await run;
      expect(event.type).toBe(JSON.parse(v.payload).type);
    } else {
      await expect(run).rejects.toMatchObject({ name: "WebhookVerificationError", reason: v.expect });
    }
  });
});

describe("verifyWebhook", () => {
  const id = "msg_test";
  const ts = 1_800_000_000;
  const payload = JSON.stringify({
    type: "contact.updated",
    created_at: "2027-01-15T08:00:00.000Z",
    data: {
      object: "contact",
      id: "con_1",
      email: "a@x.dev",
      first_name: "Amira",
      last_name: null,
      unsubscribed: false,
      properties: { plan_tier: "pro" },
      created_at: "t",
      updated_at: "t",
    },
  });
  const signed = async (overrides: Record<string, string> = {}) => ({
    "webhook-id": id,
    "webhook-timestamp": String(ts),
    "webhook-signature": await signWebhook({ id, timestamp: ts, payload, secret }),
    ...overrides,
  });

  it("signs like node:crypto", async () => {
    expect(await signWebhook({ id, timestamp: ts, payload, secret })).toBe(`v1,${reference(id, String(ts), payload)}`);
    expect(await signWebhook({ id, timestamp: ts, payload: new TextEncoder().encode(payload), secret })).toBe(
      `v1,${reference(id, String(ts), payload)}`,
    );
  });

  it("falls back to node:crypto where there is no global Web Crypto (Node 18)", async () => {
    vi.stubGlobal("crypto", undefined);
    try {
      expect(await signWebhook({ id, timestamp: ts, payload, secret })).toBe(`v1,${reference(id, String(ts), payload)}`);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns the typed event in camelCase, with contact properties as given", async () => {
    at(ts);
    const event = await verifyWebhook({ payload, headers: await signed(), secret });
    expect(event).toEqual({
      type: "contact.updated",
      createdAt: "2027-01-15T08:00:00.000Z",
      data: {
        object: "contact",
        id: "con_1",
        email: "a@x.dev",
        firstName: "Amira",
        lastName: null,
        unsubscribed: false,
        properties: { plan_tier: "pro" },
        createdAt: "t",
        updatedAt: "t",
      },
    });
  });

  it("accepts Fetch Headers, Node-style headers with any case and arrays, and a byte payload", async () => {
    at(ts);
    const h = await signed();
    await expect(verifyWebhook({ payload, headers: new Headers(h), secret })).resolves.toMatchObject({ type: "contact.updated" });
    const node = {
      "Webhook-Id": h["webhook-id"],
      "WEBHOOK-TIMESTAMP": h["webhook-timestamp"],
      "webhook-signature": ["v1,AAAA", h["webhook-signature"]],
      other: undefined,
    };
    await expect(verifyWebhook({ payload: new TextEncoder().encode(payload), headers: node as never, secret })).resolves.toMatchObject({
      type: "contact.updated",
    });

    await expect(
      verifyWebhook({
        payload,
        headers: { ...h, "webhook-id": [h["webhook-id"].slice(0, 4), h["webhook-id"].slice(4)] } as never,
        secret,
      }),
    ).rejects.toMatchObject({ reason: "invalid_signature" });
    await expect(
      verifyWebhook({
        payload,
        headers: {
          "webhook-id": h["webhook-id"].slice(0, 4),
          "Webhook-Id": h["webhook-id"].slice(4),
          "webhook-timestamp": h["webhook-timestamp"],
          "webhook-signature": h["webhook-signature"],
        },
        secret,
      }),
    ).rejects.toMatchObject({ reason: "invalid_signature" });
    await expect(
      verifyWebhook({
        payload,
        headers: { ...h, "webhook-timestamp": [h["webhook-timestamp"], h["webhook-timestamp"]] } as never,
        secret,
      }),
    ).rejects.toMatchObject({ reason: "invalid_timestamp" });

    // Coalesced Node/intermediary plain-object header strings: comma-joined `webhook-id` / `webhook-timestamp` fail,
    // while comma-joined `webhook-signature` headers during rotation succeed.
    await expect(
      verifyWebhook({
        payload,
        headers: { ...h, "webhook-id": "msg_1, msg_2" },
        secret,
      }),
    ).rejects.toMatchObject({ reason: "invalid_signature" });
    await expect(
      verifyWebhook({
        payload,
        headers: { ...h, "webhook-signature": `v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=, ${h["webhook-signature"]}` },
        secret,
      }),
    ).resolves.toMatchObject({ type: "contact.updated" });

    // Fetch Headers multiplicity: repeated `webhook-id` / `webhook-timestamp` headers are rejected, while repeated
    // `webhook-signature` headers during secret rotation succeed.
    const dupFetchId = new Headers();
    dupFetchId.append("webhook-id", h["webhook-id"].slice(0, 4));
    dupFetchId.append("webhook-id", h["webhook-id"].slice(4));
    dupFetchId.set("webhook-timestamp", h["webhook-timestamp"]);
    dupFetchId.set("webhook-signature", h["webhook-signature"]);
    await expect(verifyWebhook({ payload, headers: dupFetchId, secret })).rejects.toMatchObject({
      reason: "invalid_signature",
    });

    const dupFetchTs = new Headers();
    dupFetchTs.set("webhook-id", h["webhook-id"]);
    dupFetchTs.append("webhook-timestamp", h["webhook-timestamp"]);
    dupFetchTs.append("webhook-timestamp", h["webhook-timestamp"]);
    dupFetchTs.set("webhook-signature", h["webhook-signature"]);
    await expect(verifyWebhook({ payload, headers: dupFetchTs, secret })).rejects.toMatchObject({
      reason: "invalid_timestamp",
    });

    const rotatedFetchSig = new Headers();
    rotatedFetchSig.set("webhook-id", h["webhook-id"]);
    rotatedFetchSig.set("webhook-timestamp", h["webhook-timestamp"]);
    rotatedFetchSig.append("webhook-signature", "v1,AAAA");
    rotatedFetchSig.append("webhook-signature", h["webhook-signature"]);
    await expect(verifyWebhook({ payload, headers: rotatedFetchSig, secret })).resolves.toMatchObject({
      type: "contact.updated",
    });
  });

  it.each([
    ["a secret that is not base64", { secret: "whsec_%%%" }, "invalid_secret"],
    ["an empty secret", { secret: "whsec_" }, "invalid_secret"],
    ["a timestamp that is not a number", { headers: { "webhook-timestamp": "soon" } }, "invalid_timestamp"],
    ["a signature that is not base64", { headers: { "webhook-signature": "v1,%%%" } }, "invalid_signature"],
    ["an empty signature value", { headers: { "webhook-signature": "v1," } }, "invalid_signature"],
    ["a missing id", { headers: { "webhook-id": "" } }, "missing_headers"],
  ])("rejects %s", async (_, change, reason) => {
    at(ts);
    const headers = { ...(await signed()), ...((change as { headers?: Record<string, string> }).headers ?? {}) };
    const run = verifyWebhook({ payload, headers, secret: (change as { secret?: string }).secret ?? secret });
    await expect(run).rejects.toBeInstanceOf(WebhookVerificationError);
    await expect(run).rejects.toMatchObject({ reason });
  });

  it("honours a custom tolerance", async () => {
    at(ts + 61);
    await expect(verifyWebhook({ payload, headers: await signed(), secret, tolerance: 60 })).rejects.toMatchObject({
      reason: "timestamp_too_old",
    });
    at(ts + 59);
    await expect(verifyWebhook({ payload, headers: await signed(), secret, tolerance: 60 })).resolves.toBeTruthy();
  });

  it("rejects a signed payload that is not an event", async () => {
    at(ts);
    for (const body of ["not json", "[1]", '{"no_type":1}']) {
      const headers = { "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": `v1,${reference(id, String(ts), body)}` };
      await expect(verifyWebhook({ payload: body, headers, secret })).rejects.toMatchObject({ reason: "invalid_payload" });
    }
  });

  it("keeps the delivery report as the mail transport sent it", async () => {
    at(ts);
    const body = JSON.stringify({
      type: "email.bounced",
      created_at: "t",
      data: {
        email_id: "em_1",
        from: "a@x.dev",
        to: ["b@y.dev"],
        subject: "s",
        tags: [],
        broadcast_id: null,
        created_at: "t",
        event: { bounceType: "Permanent", extra_field: 1 },
      },
    });
    const headers = { "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": `v1,${reference(id, String(ts), body)}` };
    const event = await verifyWebhook({ payload: body, headers, secret });
    if (event.type !== "email.bounced") throw new Error("narrowing");
    expect(event.data.emailId).toBe("em_1");
    expect(event.data.event).toEqual({ bounceType: "Permanent", extra_field: 1 });
  });

  it("narrows the event union on type", () => {
    const describe = (event: WebhookEvent): string => {
      switch (event.type) {
        case "email.bounced":
          return `bounce ${event.data.event.bounceType}`;
        case "email.suppressed":
          return `suppressed ${event.data.recipients.join(",")}`;
        case "contact.created":
          return `contact ${event.data.email}`;
        default:
          return event.type;
      }
    };
    expect(describe({ type: "contact.created", createdAt: "t", data: { email: "a@x.dev" } } as WebhookEvent)).toBe("contact a@x.dev");
    expect(WEBHOOK_EVENT_TYPES).toHaveLength(17);
  });
});
