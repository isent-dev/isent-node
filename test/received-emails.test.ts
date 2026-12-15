import { describe, expect, it } from "vitest";
import { client, json } from "./helpers";

describe("received emails", () => {
  it("preserves all filters while following the last id", async () => {
    const { isent, calls } = client([
      json({ object: "list", has_more: true, data: [{ id: "em_1", domain_id: null }] }),
      json({ object: "list", has_more: false, data: [{ id: "em_2", domain_id: "dom_1" }] }),
    ]);
    const seen = [];
    const filters = { recipient: "a+b@x.dev", query: "Hi & hello", domainId: "dom_1", limit: 1, after: "em_0" };
    for await (const email of isent.receivedEmails.iterate(filters)) seen.push(email.domainId);
    expect(seen).toEqual([null, "dom_1"]);
    expect(calls.map((call) => call.query)).toEqual(
      ["em_0", "em_1"].map((after) => ({
        recipient: filters.recipient,
        query: filters.query,
        domain_id: "dom_1",
        limit: "1",
        after,
      })),
    );
  });

  it("keeps header names intact and distinguishes unavailable attachments", async () => {
    const headers = { "X_Custom-ID": "unchanged" };
    const { isent } = client([json({ headers, message_id: null, attachments: [{ id: null, content_id: "logo", available: false }] })]);
    const { data } = await isent.receivedEmails.get("em_1");
    expect(data).toEqual({ headers, messageId: null, attachments: [{ id: null, contentId: "logo", available: false }] });
  });

  it("reads arbitrary bytes and preserves download response headers", async () => {
    const bytes = Uint8Array.of(0, 255, 10, 128);
    const { isent, calls } = client([
      new Response(bytes, { headers: { "content-type": "application/octet-stream", "content-disposition": "attachment" } }),
    ]);
    const { data, headers } = await isent.receivedEmails.attachments.download("em_/1", "att_2?#");
    expect(calls[0]?.path).toBe("/received-emails/em_%2F1/attachments/att_2%3F%23");
    expect(calls[0]?.headers.accept).toBe("application/octet-stream");
    expect(data).toEqual(bytes);
    expect(headers?.["content-disposition"]).toBe("attachment");
  });

  it("handles empty files and retries with the usual GET policy", async () => {
    const { isent, calls } = client([
      json({ name: "rate_limit_exceeded", message: "retry" }, { status: 429, headers: { "retry-after": "0" } }),
      new Response(null),
    ]);
    const { data } = await isent.receivedEmails.attachments.download("em_1", "att_1");
    expect(data).toEqual(new Uint8Array());
    expect(calls).toHaveLength(2);
  });

  it("keeps JSON errors and validates both ids before fetching", async () => {
    const { isent, calls } = client([json({ name: "not_found", message: "missing" }, { status: 404 })], { throwOnError: true });
    const files = isent.receivedEmails.attachments;
    await expect(files.download("em_1", "att_1")).rejects.toMatchObject({ name: "not_found", statusCode: 404 });
    await expect(files.download("..", "att_1")).rejects.toMatchObject({ name: "validation_error" });
    await expect(files.download("em_1", "")).rejects.toMatchObject({ name: "validation_error" });
    expect(calls).toHaveLength(1);
  });
});

it("preserves sandbox variables and webhook payload fields", async () => {
  const payload = { email_id: "em_test_1", My_Custom: "hi" };
  const { isent, calls } = client([json({ event: { type: "email.received", created_at: "2026-01-01T00:00:00Z", data: payload } })]);
  const variables = { FirstName: "Ada" };
  const { data } = await isent.emails.simulate({
    from: "a@x.dev",
    to: ["b@y.dev"],
    subject: "Hi",
    html: "{{FirstName}}",
    event: "email.received",
    variables,
  });
  expect(calls[0]?.body).toMatchObject({ variables });
  expect(data?.event).toEqual({ type: "email.received", createdAt: "2026-01-01T00:00:00Z", data: payload });
});
