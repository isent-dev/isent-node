import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backoffDelay, encodePath, parseHttpDate, parseRetryAfter } from "../src/core/http";
import { secureRandomReady } from "../src/core/uuid";
import { IsentError, uuidv7, VERSION } from "../src/index";
import { client, json } from "./helpers";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const send = { from: "a@x.dev", to: "b@y.dev", subject: "Hi", text: "Hi" };
const apiError = (status: number, name: string, headers: Record<string, string> = {}) =>
  json({ statusCode: status, name, message: `${name} happened` }, { status, headers });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Runs `run` while advancing the fake clock until it settles. */
async function settle<T>(run: Promise<T>): Promise<T> {
  let done = false;
  const tracked = run.finally(() => {
    done = true;
  });
  while (!done) await vi.advanceTimersByTimeAsync(100);
  return tracked;
}

describe("request building", () => {
  it("sends the key, user agent, accept and JSON headers", async () => {
    const { isent, calls } = client([json({ id: "em_1" })]);
    await isent.emails.send(send);
    const h = calls[0]!.headers;
    expect(h.authorization).toBe("Bearer is_test_key");
    expect(h["user-agent"]).toBe(`isent-typescript/${VERSION}`);
    expect(h.accept).toBe("application/json");
    expect(h["content-type"]).toBe("application/json");
    expect(calls[0]!.url.origin + calls[0]!.url.pathname).toBe("https://api.test/v1/emails");
  });

  it("adds client and per-request headers, but never lets them replace the key", async () => {
    const { isent, calls } = client([json({})], { headers: { "X-Team": "a", Authorization: "Bearer other" } });
    await isent.domains.list({ headers: { "X-Trace": "t1", "x-team": "b" } });
    const h = calls[0]!.headers;
    expect(h["x-team"]).toBe("b");
    expect(h["x-trace"]).toBe("t1");
    expect(h.authorization).toBe("Bearer is_test_key");
  });

  it("converts query parameters to snake_case and leaves out undefined and null", async () => {
    const { isent, calls } = client([json({ object: "list", has_more: false, data: [] })]);
    await isent.contacts.list({ segmentId: "seg_1", search: undefined, limit: 10 });
    expect(calls[0]!.query).toEqual({ segment_id: "seg_1", limit: "10" });
  });

  it("converts the body to snake_case, Dates to ISO 8601, and drops undefined keys", async () => {
    const { isent, calls } = client([json({ id: "em_1" })]);
    await isent.emails.send({ ...send, replyTo: ["r@x.dev"], scheduledAt: new Date(Date.UTC(2030, 0, 2)), cc: undefined });
    expect(calls[0]!.body).toEqual({ ...send, to: [send.to], reply_to: ["r@x.dev"], scheduled_at: "2030-01-02T00:00:00.000Z" });
  });

  it("returns camelCase data and lowercased headers", async () => {
    const { isent } = client([
      json({ object: "domain", id: "dom_1", open_tracking: true, dns_provider: null }, { headers: { "RateLimit-Remaining": "9" } }),
    ]);
    const { data, error, headers } = await isent.domains.get("dom_1");
    expect(error).toBeNull();
    expect(data).toEqual({ object: "domain", id: "dom_1", openTracking: true, dnsProvider: null });
    expect(headers?.["ratelimit-remaining"]).toBe("9");
  });

  it("resolves data null for an empty success body", async () => {
    const { isent } = client([new Response(null, { status: 204 })]);
    const { data, error } = await isent.domains.remove("dom_1");
    expect(error).toBeNull();
    expect(data).toBeNull();
  });
});

describe("idempotency keys", () => {
  it("generates a key when the caller passes a blank one, and keeps it across retries", async () => {
    for (const options of [{ idempotencyKey: "" }, { idempotencyKey: "  " }, { headers: { "Idempotency-Key": "" } }]) {
      const { isent, calls } = client([new TypeError("socket hang up"), json({ id: "em_1" })], { maxRetries: 1 });
      const { error } = await settle(isent.emails.send(send, options));
      expect(error).toBeNull();
      expect(calls).toHaveLength(2);
      const keys = calls.map((c) => c.headers["idempotency-key"]);
      expect(keys[0]).toMatch(UUID_V7);
      expect(keys[1]).toBe(keys[0]);
    }
  });

  it("generates a UUID v7 for emails.send, emails.batch and events.send", async () => {
    const { isent, calls } = client([json({})]);
    await isent.emails.send(send);
    await isent.emails.batch([send]);
    await isent.events.send({ event: "user.signed_up", email: "a@x.dev" });
    const keys = calls.map((c) => c.headers["idempotency-key"]);
    for (const key of keys) expect(key).toMatch(UUID_V7);
    expect(new Set(keys).size).toBe(3);
  });

  it("uses the caller's key, from the option or a header", async () => {
    const { isent, calls } = client([json({})]);
    await isent.emails.send(send, { idempotencyKey: "order-42" });
    await isent.emails.send(send, { headers: { "Idempotency-Key": "order-43" } });
    expect(calls.map((c) => c.headers["idempotency-key"])).toEqual(["order-42", "order-43"]);
  });

  it("sends none on other operations, even one passed to the call", async () => {
    const { isent, calls } = client([json({})]);
    await isent.domains.create({ name: "mail.acme.com" }, { idempotencyKey: "ignored" });
    await isent.contacts.create({ email: "a@x.dev" }, { headers: { "Idempotency-Key": "ignored" } });
    await isent.request({ method: "POST", path: "/contacts", body: {} }, { headers: { "idempotency-key": "ignored" } });
    for (const call of calls) expect(call.headers["idempotency-key"]).toBeUndefined();
  });

  it("never sends a client-wide Idempotency-Key, whatever its case", async () => {
    for (const name of ["Idempotency-Key", "idempotency-key", "IDEMPOTENCY-KEY"]) {
      const { isent, calls } = client([json({})], { headers: { [name]: "client-wide", "X-Team": "a" } });
      type Options = { idempotencyKey?: string; headers?: Record<string, string> };
      const ops: Record<string, (options?: Options) => Promise<unknown>> = {
        "emails.send": (options) => isent.emails.send(send, options),
        "emails.batch": (options) => isent.emails.batch([send], options),
        "events.send": (options) => isent.events.send({ event: "user.signed_up", email: "a@x.dev" }, options),
      };
      for (const [op, run] of Object.entries(ops)) {
        calls.length = 0;
        await run();
        await run();
        await run({ idempotencyKey: " " });
        const generated = calls.map((c) => c.headers["idempotency-key"]);
        for (const key of generated) expect(key, op).toMatch(UUID_V7);
        expect(new Set(generated).size, op).toBe(3);

        await run({ headers: { "Idempotency-Key": "per-call-header" } });
        expect(calls.at(-1)!.headers["idempotency-key"], op).toBe("per-call-header");
        await run({ idempotencyKey: "per-call-option" });
        expect(calls.at(-1)!.headers["idempotency-key"], op).toBe("per-call-option");
      }

      calls.length = 0;
      await isent.contacts.create({ email: "a@x.dev" });
      await isent.domains.list();
      await isent.request({ method: "POST", path: "/contacts", body: {} });
      for (const call of calls) {
        expect(call.headers["idempotency-key"], name).toBeUndefined();
        expect(call.headers["x-team"]).toBe("a");
      }
    }
  });

  it("keeps the same key across retries and shows the replay header", async () => {
    const { isent, calls } = client([
      apiError(503, "internal_server_error"),
      json({ id: "em_1" }, { headers: { "idempotent-replayed": "true" } }),
    ]);
    const result = await settle(isent.emails.send(send));
    expect(calls).toHaveLength(2);
    expect(calls[0]!.headers["idempotency-key"]).toBe(calls[1]!.headers["idempotency-key"]);
    expect(result.headers?.["idempotent-replayed"]).toBe("true");
  });

  it("uuidv7 encodes the time in the first 48 bits", () => {
    const id = uuidv7(0x0123456789ab);
    expect(id).toMatch(UUID_V7);
    expect(id.replace(/-/g, "").slice(0, 12)).toBe("0123456789ab");
  });

  it("uuidv7 takes its random bits from Web Crypto, never Math.random", () => {
    const random = vi.spyOn(Math, "random");
    const fill = vi.spyOn(globalThis.crypto, "getRandomValues");
    try {
      expect(uuidv7()).toMatch(UUID_V7);
      expect(fill).toHaveBeenCalledTimes(1);
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
      fill.mockRestore();
    }
  });

  it("uuidv7 uses node:crypto where the global Web Crypto is missing (Node.js 18)", async () => {
    vi.stubGlobal("crypto", undefined);
    const random = vi.spyOn(Math, "random");
    try {
      await secureRandomReady();
      expect(uuidv7()).toMatch(UUID_V7);
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("uuidv7 works at once without the global Web Crypto where node:crypto loads synchronously", async () => {
    vi.stubGlobal("crypto", undefined);
    vi.resetModules();
    // The asynchronous import finds nothing, so only the synchronous load (getBuiltinModule, or CJS require) helps.
    vi.doMock("node:crypto", () => ({}));
    try {
      const fresh = await import("../src/core/uuid");
      expect(fresh.uuidv7()).toMatch(UUID_V7);
    } finally {
      vi.doUnmock("node:crypto");
      vi.resetModules();
      vi.unstubAllGlobals();
    }
  });

  it("a send without the global Web Crypto still gets a key", async () => {
    vi.stubGlobal("crypto", undefined);
    try {
      const { isent, calls } = client([json({ id: "em_1" })]);
      const { error } = await isent.emails.send(send);
      expect(error).toBeNull();
      expect(calls[0]!.headers["idempotency-key"]).toMatch(UUID_V7);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("path parameters", () => {
  it.each([
    ["an empty id", () => client().isent.emails.get("")],
    ['"."', () => client().isent.domains.remove(".")],
    ['".."', () => client().isent.emails.cancel("..")],
    ['".." as the second id', () => client().isent.webhooks.deliveries.replay("wh_1", "..")],
    ['".." as an address', () => client().isent.suppressions.remove("..")],
  ])("refuses %s before sending", async (_, run) => {
    const { error, data } = await run();
    expect(data).toBeNull();
    expect(error).toBeInstanceOf(IsentError);
    expect(error).toMatchObject({ name: "validation_error", statusCode: null });
  });

  it("sends nothing, and throws with throwOnError", async () => {
    const { isent, calls } = client([json({})], { throwOnError: true });
    await expect(isent.emails.get("..")).rejects.toMatchObject({ name: "validation_error" });
    await expect(isent.webhooks.deliveries.iterate("").next()).rejects.toMatchObject({ name: "validation_error" });
    expect(calls).toHaveLength(0);
  });

  it("sends other ids with dots, encoded", async () => {
    const { isent, calls } = client([json({ id: "con_1" })]);
    await isent.contacts.get("first.last@example.com");
    await isent.emails.get("...");
    await isent.emails.get("../x");
    expect(calls.map((c) => c.url.pathname)).toEqual(["/v1/contacts/first.last@example.com", "/v1/emails/...", "/v1/emails/..%2Fx"]);
  });
});

describe("redirects", () => {
  it("never follows one: the API request asks fetch not to, and a 3xx is an error", async () => {
    const { isent, calls } = client([new Response(null, { status: 307, headers: { location: "https://elsewhere.test/v1/emails/em_1" } })]);
    const { data, error } = await isent.emails.get("em_1");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.redirect).toBe("manual");
    expect(data).toBeNull();
    expect(error).toMatchObject({ name: "unknown_error", statusCode: 307 });
  });

  it("does not retry a redirect", async () => {
    const { isent, calls } = client([new Response(null, { status: 302, headers: { location: "/elsewhere" } })], { maxRetries: 2 });
    await isent.domains.list();
    expect(calls).toHaveLength(1);
  });
});

describe("retries", () => {
  it("retries a GET on 5xx, then succeeds", async () => {
    const { isent, calls } = client([
      apiError(500, "internal_server_error"),
      apiError(502, "internal_server_error"),
      json({ id: "dom_1" }),
    ]);
    const { data, error } = await settle(isent.domains.get("dom_1"));
    expect(error).toBeNull();
    expect(data).toEqual({ id: "dom_1" });
    expect(calls).toHaveLength(3);
  });

  it("retries a GET on a network error", async () => {
    const { isent, calls } = client([new TypeError("fetch failed"), json({ id: "dom_1" })]);
    const { error } = await settle(isent.domains.get("dom_1"));
    expect(error).toBeNull();
    expect(calls).toHaveLength(2);
  });

  it("does not retry a POST without an idempotency key", async () => {
    const { isent, calls } = client([apiError(500, "internal_server_error"), json({})]);
    const { error } = await settle(isent.domains.create({ name: "mail.acme.com" }));
    expect(error?.name).toBe("internal_server_error");
    expect(calls).toHaveLength(1);
  });

  it("does not retry a POST without a key after a network error", async () => {
    const { isent, calls } = client([new TypeError("socket hang up"), json({})]);
    const { error } = await settle(isent.webhooks.rotateSecret("wh_1"));
    expect(error?.name).toBe("network_error");
    expect(calls).toHaveLength(1);
  });

  it("does not retry 501 or 4xx", async () => {
    const a = client([apiError(501, "not_implemented"), json({})]);
    expect((await settle(a.isent.domains.list())).error?.name).toBe("not_implemented");
    expect(a.calls).toHaveLength(1);
    const b = client([apiError(422, "validation_error"), json({})]);
    expect((await settle(b.isent.emails.send(send))).error?.name).toBe("validation_error");
    expect(b.calls).toHaveLength(1);
  });

  it("stops after maxRetries and returns the last error", async () => {
    const { isent, calls } = client([apiError(503, "internal_server_error")], { maxRetries: 3 });
    const { error } = await settle(isent.domains.list());
    expect(error?.statusCode).toBe(503);
    expect(calls).toHaveLength(4);
  });

  it("does not retry with maxRetries 0", async () => {
    const { isent, calls } = client([apiError(503, "internal_server_error")], { maxRetries: 0 });
    await settle(isent.domains.list());
    expect(calls).toHaveLength(1);
  });

  it("exposes a fully blocked event as a quota error without successful runs", async () => {
    const { isent, calls } = client([apiError(429, "monthly_quota_exceeded")], { maxRetries: 0 });
    const { error, data } = await isent.events.send({ event: "order.paid", contactId: "con_1" });
    expect(error).toMatchObject({ name: "monthly_quota_exceeded", statusCode: 429 });
    expect(data).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("waits retry-after seconds on 429", async () => {
    const { isent, calls } = client([apiError(429, "rate_limit_exceeded", { "retry-after": "3" }), json({ id: "em_1" })]);
    const pending = isent.emails.send(send);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
    expect((await pending).data).toEqual({ id: "em_1" });
  });

  it("waits until a retry-after HTTP date on 429", async () => {
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    const date = new Date("2030-01-01T00:00:05Z").toUTCString();
    const { isent, calls } = client([apiError(429, "rate_limit_exceeded", { "retry-after": date }), json({})]);
    const pending = isent.domains.list();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
    await pending;
  });

  it("does not wait for a retry-after over 60 s", async () => {
    const { isent, calls } = client([apiError(429, "monthly_quota_exceeded", { "retry-after": "3600" }), json({})]);
    const { error, headers } = await isent.emails.send(send);
    expect(error?.name).toBe("monthly_quota_exceeded");
    expect(headers?.["retry-after"]).toBe("3600");
    expect(calls).toHaveLength(1);
  });

  it("backs off with full jitter, capped", () => {
    expect(backoffDelay(0, () => 0.999)).toBe(499);
    expect(backoffDelay(1, () => 0.5)).toBe(500);
    expect(backoffDelay(10, () => 0.999)).toBe(7_992);
    expect(backoffDelay(3, () => 0)).toBe(0);
  });

  it("parses retry-after", () => {
    expect(parseRetryAfter("2")).toBe(2_000);
    expect(parseRetryAfter(" 2 ")).toBe(2_000);
    expect(parseRetryAfter("0.5")).toBe(500);
    expect(parseRetryAfter("0")).toBe(0);
    expect(parseRetryAfter(undefined)).toBeUndefined();
    expect(parseRetryAfter("")).toBeUndefined();
    expect(parseRetryAfter("soon")).toBeUndefined();
    for (const notDecimal of ["0x10", "0b1", "0o7", "1e3", "-1", "+5", ".5", "NaN", "Infinity", "-Infinity", "1_000"]) {
      expect(parseRetryAfter(notDecimal), notDecimal).toBeUndefined();
    }
    expect(parseRetryAfter("Wed, 01 Jan 2031 00:00:10 GMT", Date.UTC(2031, 0, 1))).toBe(10_000);
    expect(parseRetryAfter("Wed, 01 Jan 2031 00:00:10 GMT", Date.UTC(2032, 0, 1))).toBe(0);
  });
});

/** A fetch that never answers until its signal aborts. */
function neverFetch() {
  const calls: number[] = [];
  const fetch = (_: string, init: RequestInit) =>
    new Promise<Response>((_, reject) => {
      calls.push(1);
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  return { fetch, calls };
}

describe("timeouts, aborts and failures", () => {
  it("times out each attempt and retries GETs", async () => {
    const never = neverFetch();
    const { isent } = client([], { fetch: never.fetch, timeout: 1_000, maxRetries: 1 });
    const { error } = await settle(isent.domains.list());
    expect(error).toBeInstanceOf(IsentError);
    expect(error?.name).toBe("timeout");
    expect(error?.statusCode).toBeNull();
    expect(never.calls).toHaveLength(2);
  });

  it("uses the per-request timeout", async () => {
    const never = neverFetch();
    const { isent } = client([], { fetch: never.fetch, timeout: 60_000 });
    const pending = isent.domains.create({ name: "x.dev" }, { timeout: 50 });
    await vi.advanceTimersByTimeAsync(50);
    expect((await pending).error?.message).toBe("No answer within 50 ms.");
  });

  it("aborts a request in flight without retrying", async () => {
    const never = neverFetch();
    const { isent } = client([], { fetch: never.fetch });
    const controller = new AbortController();
    const pending = isent.domains.list({ signal: controller.signal });
    await vi.advanceTimersByTimeAsync(10);
    controller.abort();
    const { error, headers } = await pending;
    expect(error?.name).toBe("aborted");
    expect(headers).toBeNull();
    expect(never.calls).toHaveLength(1);
  });

  it("aborts before sending when the signal is already aborted", async () => {
    const { isent } = client([json({})]);
    const { error } = await isent.domains.list({ signal: AbortSignal.abort() });
    expect(error?.name).toBe("aborted");
  });

  it("aborts during the backoff wait", async () => {
    const { isent, calls } = client([apiError(503, "internal_server_error")]);
    const controller = new AbortController();
    const pending = isent.domains.list({ signal: controller.signal });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    const { error } = await pending;
    expect(error?.name).toBe("aborted");
    expect(calls).toHaveLength(1);
  });

  it("reports a network error", async () => {
    const { isent } = client([new TypeError("getaddrinfo ENOTFOUND")], { maxRetries: 0 });
    const { error } = await isent.domains.list();
    expect(error?.name).toBe("network_error");
    expect(error?.message).toContain("ENOTFOUND");
    expect(error?.cause).toBeInstanceOf(TypeError);
  });

  it("reports a success body that is not JSON", async () => {
    const { isent } = client([new Response("<html>", { status: 200, headers: { "x-request-id": "req_1" } })]);
    const { error } = await isent.domains.list();
    expect(error).toMatchObject({ name: "unknown_error", statusCode: 200, requestId: "req_1" });
  });

  it("reports an error body that is not JSON, or not an error", async () => {
    const a = client([new Response("Bad gateway", { status: 502, statusText: "Bad Gateway" })], { maxRetries: 0 });
    const { error } = await a.isent.domains.list();
    expect(error).toMatchObject({ name: "unknown_error", statusCode: 502 });
    expect(error?.message).toBe("The API answered 502 Bad Gateway without an error body.");
    const b = client([json({ oops: true }, { status: 400 })]);
    expect((await b.isent.domains.list()).error).toMatchObject({ name: "unknown_error", statusCode: 400 });
  });
});

describe("errors", () => {
  it("parses the API error into an IsentError", async () => {
    const { isent } = client([apiError(422, "invalid_from_address", { "x-request-id": "req_9" })]);
    const { data, error, headers } = await isent.emails.send(send);
    expect(data).toBeNull();
    expect(error).toBeInstanceOf(IsentError);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      name: "invalid_from_address",
      statusCode: 422,
      requestId: "req_9",
      message: "invalid_from_address happened",
    });
    expect(error?.toJSON()).toEqual({
      name: "invalid_from_address",
      statusCode: 422,
      message: "invalid_from_address happened",
      requestId: "req_9",
    });
    expect(headers?.["x-request-id"]).toBe("req_9");
  });

  it("takes statusCode from the HTTP status, not the body", async () => {
    const { isent } = client([json({ statusCode: 0, name: "conflict", message: "Busy." }, { status: 409 })]);
    expect((await isent.broadcasts.cancel("bc_1")).error).toMatchObject({ name: "conflict", statusCode: 409 });
  });

  it("falls back to the HTTP status when statusCode is missing, and to the platform request id", async () => {
    const { isent } = client([
      json({ name: "not_found", message: "No such domain." }, { status: 404, headers: { "x-vercel-id": "fra1::abc" } }),
    ]);
    const { error } = await isent.domains.get("dom_x");
    expect(error).toMatchObject({ name: "not_found", statusCode: 404, requestId: "fra1::abc" });
  });

  it("throws instead with throwOnError", async () => {
    const { isent } = client([apiError(404, "not_found")], { throwOnError: true });
    await expect(isent.domains.get("dom_x")).rejects.toMatchObject({ name: "not_found", statusCode: 404 });
    const ok = client([json({ id: "dom_1" })], { throwOnError: true });
    const { data, error } = await ok.isent.domains.get("dom_1");
    expect(error).toBeNull();
    expect(data.id).toBe("dom_1");
  });

  it("throws client errors too with throwOnError", async () => {
    const { isent } = client([new TypeError("offline")], { throwOnError: true, maxRetries: 0 });
    await expect(isent.domains.list()).rejects.toMatchObject({ name: "network_error" });
  });
});

describe("encodePath", () => {
  it("escapes everything but @ and +", () => {
    expect(encodePath("a+b@x.dev")).toBe("a+b@x.dev");
    expect(encodePath("../x y")).toBe("..%2Fx%20y");
  });
});

describe("retry-after HTTP dates", () => {
  const TZ = process.env.TZ;
  const at = Date.UTC(1994, 10, 6, 8, 49, 37); // ten seconds before 08:49:47 GMT
  beforeEach(() => {
    vi.useRealTimers();
    // Five hours behind GMT that day: a local reading is off by hours.
    process.env.TZ = "America/Toronto";
  });
  afterEach(() => {
    process.env.TZ = TZ;
  });

  it("reads all three RFC 9110 forms as GMT in a time zone that is not", () => {
    // Date.parse reads asctime as local time: the bug this guards against.
    expect(Date.parse("Sun Nov  6 08:49:47 1994") - at).not.toBe(10_000);
    for (const value of ["Sun, 06 Nov 1994 08:49:47 GMT", "Sunday, 06-Nov-94 08:49:47 GMT", "Sun Nov  6 08:49:47 1994"]) {
      expect(parseHttpDate(value), value).toBe(at + 10_000);
      expect(parseRetryAfter(value, at), value).toBe(10_000);
    }
    expect(parseHttpDate("Thu Jan 15 23:59:60 2026")).toBe(Date.UTC(2026, 0, 16));
  });

  it("reads an RFC 850 two-digit year as at most 50 years ahead", () => {
    expect(parseHttpDate("Sunday, 06-Nov-94 08:49:47 GMT", Date.UTC(2026, 0, 1))).toBe(Date.UTC(1994, 10, 6, 8, 49, 47));
    expect(parseHttpDate("Monday, 06-Nov-30 08:49:47 GMT", Date.UTC(2026, 0, 1))).toBe(Date.UTC(2030, 10, 6, 8, 49, 47));
    expect(parseHttpDate("Monday, 06-Nov-76 08:49:47 GMT", Date.UTC(2026, 0, 1))).toBe(Date.UTC(2076, 10, 6, 8, 49, 47));
    expect(parseHttpDate("Monday, 06-Nov-77 08:49:47 GMT", Date.UTC(2026, 0, 1))).toBe(Date.UTC(1977, 10, 6, 8, 49, 47));
  });

  it("refuses what is not an HTTP date", () => {
    for (const value of [
      "Sun, 06 Nov 1994 08:49:47 +0000",
      "Sun, 06 Nov 1994 08:49:47",
      "2030-01-01T00:00:00Z",
      "sun, 06 nov 1994 08:49:47 gmt",
      "Sun Nov 6 08:49:47 1994",
      "Sun, 06 Foo 1994 08:49:47 GMT",
      "Sun, 06 Nov 1994 08:49:47 1994",
      "Sun Nov  6 08:49:47 GMT",
    ]) {
      expect(parseHttpDate(value), value).toBeUndefined();
      expect(parseRetryAfter(value, at), value).toBeUndefined();
    }
  });
});
