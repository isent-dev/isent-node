import { describe, expect, it } from "vitest";
import type { BatchEmailParams } from "../src/index";
import { client, json } from "./helpers";
import { operations } from "./operations";

describe("every resource method", () => {
  it.each(operations.map((op) => [op.operationId, op] as const))("%s sends the right request", async (_, op) => {
    const { isent, calls } = client([json({ object: "list", has_more: false, data: [] })]);
    const result = (await op.call(isent)) as { error: unknown };
    expect(result.error).toBeNull();
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.method).toBe(op.method);
    expect(decodeURIComponent(call.path)).toBe(op.path);
    expect(call.query).toEqual(op.query ?? {});
    if (op.body === undefined) {
      expect(call.body).toBeUndefined();
      expect(call.headers["content-type"]).toBeUndefined();
    } else {
      expect(call.body).toEqual(op.body);
      expect(call.headers["content-type"]).toBe("application/json");
    }
    expect(call.headers["idempotency-key"] !== undefined).toBe(op.idempotent === true);
  });

  it("keeps @ and + readable in path segments and escapes the rest", async () => {
    const { isent, calls } = client();
    await isent.contacts.get("a+b@x.dev");
    await isent.suppressions.remove("a b/c?@x.dev");
    expect(calls[0]!.url.pathname).toBe("/v1/contacts/a+b@x.dev");
    expect(calls[1]!.url.pathname).toBe("/v1/suppressions/a%20b%2Fc%3F@x.dev");
  });

  it("webhooks.verify is the same as verifyWebhook", async () => {
    const { isent } = client();
    await expect(isent.webhooks.verify({ payload: "{}", headers: {}, secret: "whsec_AAAA" })).rejects.toMatchObject({
      reason: "missing_headers",
    });
  });

  it("sends one address per recipient field as an array, in send and batch", async () => {
    const { isent, calls } = client([json({ id: "em_1" })]);
    const one = { from: "a@x.dev", to: "b@y.dev", cc: "c@y.dev", bcc: "d@y.dev", replyTo: "e@x.dev", subject: "Hi", text: "Hi" };
    const lists = { to: ["b@y.dev"], cc: ["c@y.dev"], bcc: ["d@y.dev"], reply_to: ["e@x.dev"] };
    await isent.emails.send(one);
    await isent.emails.batch([one, { from: "a@x.dev", to: ["f@y.dev", "g@y.dev"], subject: "Hi", text: "Hi" }]);
    expect(calls[0]!.body).toMatchObject(lists);
    const [first, second] = calls[1]!.body as Record<string, unknown>[];
    expect(first).toMatchObject(lists);
    expect(second).toEqual({ from: "a@x.dev", to: ["f@y.dev", "g@y.dev"], subject: "Hi", text: "Hi" });
    expect(one.to).toBe("b@y.dev");
  });

  it("refuses a batch email with attachments or scheduling before sending anything", async () => {
    const { isent, calls } = client([json({ data: [] })]);
    const email = { from: "a@x.dev", to: "b@y.dev", subject: "Hi", text: "Hi" };
    for (const extra of [{ attachments: [{ content: "eA==", filename: "x.txt" }] }, { scheduledAt: "in 1 hour" }]) {
      const batch = [email, { ...email, ...extra }] as BatchEmailParams[];
      const { data, error } = await isent.emails.batch(batch);
      expect(data).toBeNull();
      expect(error).toMatchObject({ name: "validation_error", statusCode: null });
      expect(error?.message).toContain("Batch email 1");
    }
    const throwing = client([json({ data: [] })], { throwOnError: true });
    await expect(
      throwing.isent.emails.batch([{ ...email, scheduledAt: "in 1 hour" }] as unknown as BatchEmailParams[]),
    ).rejects.toMatchObject({
      name: "validation_error",
    });
    expect(calls).toHaveLength(0);
    expect(throwing.calls).toHaveLength(0);
  });
});
