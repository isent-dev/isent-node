import { format, inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { client, json } from "./helpers";

const TOKEN = "is_live_SECRET123";
const SIGNING = "whsec_TOPSECRET";
const apiKey = { object: "api_key", id: "key_1", name: "CI", permission: "full_access", token_prefix: "is_live_SECR", token: TOKEN };
const webhook = {
  object: "webhook",
  id: "wh_1",
  url: "https://example.com/hook",
  events: ["email.sent"],
  status: "enabled",
  signing_secret: SIGNING,
};

/** Every string form a secret could leak through. */
function stringForms(value: unknown): string[] {
  const deno = (value as Record<symbol, (inspect: (v: unknown, o?: unknown) => string, options: unknown) => string>)[
    Symbol.for("Deno.customInspect")
  ];
  return [
    inspect(value),
    inspect(value, { depth: null, showHidden: true }),
    inspect({ nested: [value] }, { depth: null }),
    format("%s %o %O %j %j", value, value, value, value, { other: 1 }),
    JSON.stringify(value),
    JSON.stringify({ logged: [value] }, null, 2),
    format(value),
    String(value),
    `${value}`,
    deno ? deno((v, o) => inspect(v, o as object), {}) : "",
  ];
}

describe("secrets in string forms", () => {
  it("redacts a new API key's token, which stays readable and in a copy", async () => {
    const { isent } = client([json(apiKey)]);
    const { data } = await isent.apiKeys.create({ name: "CI" });
    expect(data?.token).toBe(TOKEN);
    expect(JSON.parse(JSON.stringify(data))).toMatchObject({ token: "[redacted]", tokenPrefix: "is_live_SECR", id: "key_1" });
    expect(JSON.parse(JSON.stringify({ ...data }))).toMatchObject({ token: TOKEN, tokenPrefix: "is_live_SECR" });
    expect(Object.keys(data!)).toContain("token");
    for (const shown of stringForms(data)) {
      expect(shown).not.toContain("SECRET123");
    }
    expect(inspect(data)).toContain("[redacted]");
    expect(inspect(data)).toContain("key_1");
    expect(String(data)).toContain("[redacted]");
  });

  it("redacts a webhook's signing secret on create and rotateSecret", async () => {
    const { isent } = client([json(webhook)]);
    for (const { data } of [
      await isent.webhooks.create({ url: webhook.url, events: ["email.sent"] }),
      await isent.webhooks.rotateSecret("wh_1"),
    ]) {
      expect(data?.signingSecret).toBe(SIGNING);
      expect(JSON.parse(JSON.stringify(data)).signingSecret).toBe("[redacted]");
      expect(JSON.parse(JSON.stringify({ ...data })).signingSecret).toBe(SIGNING);
      for (const shown of stringForms(data)) {
        expect(shown).not.toContain("TOPSECRET");
      }
      expect(inspect(data)).toContain("[redacted]");
      expect(inspect(data)).toContain("wh_1");
    }
  });

  it("redacts with throwOnError too", async () => {
    const { isent } = client([json(apiKey)], { throwOnError: true });
    const { data } = await isent.apiKeys.create({ name: "CI" });
    expect(data.token).toBe(TOKEN);
    expect(inspect(data)).not.toContain("SECRET123");
  });

  it("never shows the client's API key", () => {
    const { isent } = client([json({})], { headers: { "X-Team": "a" } });
    for (const shown of [...stringForms(isent), inspect(isent.emails, { depth: null, showHidden: true }), JSON.stringify(isent)]) {
      expect(shown).not.toContain("is_test_key");
    }
  });
});
