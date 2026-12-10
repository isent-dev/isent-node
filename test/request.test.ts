import { describe, expect, it } from "vitest";
import { IsentError } from "../src/index";
import { client, json } from "./helpers";

// Isent#request: any operation with the API's own JSON, through the same retries, idempotency and errors.
describe("Isent#request", () => {
  it("sends the query and body as given and returns the body unconverted", async () => {
    const reply = { object: "contact", id: "con_1", first_name: "Amira", properties: { planTier: "pro" } };
    const { isent, calls } = client([json(reply)]);
    const { data, error } = await isent.request({
      method: "PATCH",
      path: "/contacts/con_1",
      query: { segment_id: "seg_1", skip: undefined, none: null },
      body: { first_name: "Amira", properties: { planTier: "pro" } },
    });
    expect(error).toBeNull();
    expect(data).toEqual(reply);
    expect(calls[0]!.method).toBe("PATCH");
    expect(calls[0]!.url.href).toBe("https://api.test/v1/contacts/con_1?segment_id=seg_1");
    expect(calls[0]!.body).toEqual({ first_name: "Amira", properties: { planTier: "pro" } });
    expect(calls[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("generates an idempotency key for idempotent operations and keeps it across retries", async () => {
    const { isent, calls } = client([json({ name: "internal_server_error", message: "x" }, { status: 500 }), json({ id: "em_1" })], {
      maxRetries: 1,
    });
    const { data } = await isent.request({ method: "POST", path: "/emails", body: { to: "a@x.dev" }, idempotent: true });
    expect(data).toEqual({ id: "em_1" });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.headers["idempotency-key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(calls[1]!.headers["idempotency-key"]).toBe(calls[0]!.headers["idempotency-key"]);
  });

  it("uses the caller's idempotency key", async () => {
    const { isent, calls } = client([json({ id: "em_1" })]);
    await isent.request({ method: "POST", path: "/emails", body: {}, idempotent: true }, { idempotencyKey: "order-1" });
    expect(calls[0]!.headers["idempotency-key"]).toBe("order-1");
  });

  it("answers API errors as IsentError", async () => {
    const { isent } = client([json({ statusCode: 404, name: "not_found", message: "No such email." }, { status: 404 })]);
    const { data, error } = await isent.request({ method: "GET", path: "/emails/em_x" });
    expect(data).toBeNull();
    expect(error).toBeInstanceOf(IsentError);
    expect(error).toMatchObject({ name: "not_found", statusCode: 404 });
  });

  it.each([
    "emails",
    "//evil.test/v1/emails",
    "https://evil.test/emails",
    "/emails/..",
    "/../admin",
    "/emails/./em_1",
    "/emails/%2e%2e",
    "/emails/.%2E",
    "/emails/%2E",
    "/emails/.\t.",
    "/emails\\..\\admin",
  ])("refuses the path %s without sending", async (path) => {
    const { isent, calls } = client();
    const { error } = await isent.request({ method: "GET", path });
    expect(error?.message).toContain("starting with a single");
    expect(calls).toHaveLength(0);
  });

  it("throws with throwOnError", async () => {
    const { isent } = client([json({}, { status: 200 })], { throwOnError: true });
    await expect(isent.request({ method: "GET", path: "nope" })).rejects.toBeInstanceOf(IsentError);
  });
});
