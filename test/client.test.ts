import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BASE_URL, Isent, IsentError, VERSION } from "../src/index";
import { json, mockFetch } from "./helpers";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Isent", () => {
  it("throws missing_api_key without a key or ISENT_API_KEY", () => {
    vi.stubEnv("ISENT_API_KEY", "");
    expect(() => new Isent()).toThrow(IsentError);
    try {
      new Isent();
    } catch (error) {
      expect(error).toMatchObject({ name: "missing_api_key", statusCode: null });
      expect((error as Error).message).toContain("ISENT_API_KEY");
    }
  });

  it("reads ISENT_API_KEY and ISENT_BASE_URL", async () => {
    vi.stubEnv("ISENT_API_KEY", "is_test_env");
    vi.stubEnv("ISENT_BASE_URL", "http://localhost:4010/v1/");
    const { fetch, calls } = mockFetch(json({ object: "list", has_more: false, data: [] }));
    await new Isent(undefined, { fetch }).domains.list();
    expect(calls[0]!.headers.authorization).toBe("Bearer is_test_env");
    expect(calls[0]!.url.href).toBe("http://localhost:4010/v1/domains");
  });

  it("prefers the key and base URL it is given", async () => {
    vi.stubEnv("ISENT_API_KEY", "is_test_env");
    const { fetch, calls } = mockFetch(json({}));
    await new Isent("is_live_arg", { fetch, baseUrl: "https://eu.api.test/v1///" }).domains.list();
    expect(calls[0]!.headers.authorization).toBe("Bearer is_live_arg");
    expect(calls[0]!.url.href).toBe("https://eu.api.test/v1/domains");
  });

  it("defaults to the production API and the global fetch", async () => {
    vi.stubEnv("ISENT_BASE_URL", "");
    expect(DEFAULT_BASE_URL).toBe("https://api.isent.dev/v1");
    const { fetch, calls } = mockFetch(json({}));
    vi.stubGlobal("fetch", fetch);
    await new Isent("is_test_key").domains.list();
    expect(calls[0]!.url.href).toBe("https://api.isent.dev/v1/domains");
  });

  it("explains a missing fetch", () => {
    vi.stubGlobal("fetch", undefined);
    expect(() => new Isent("is_test_key")).toThrow(/options\.fetch/);
  });

  it("warns once when it runs in a browser", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", {});
    new Isent("is_test_key", { fetch: mockFetch().fetch });
    new Isent("is_test_key", { fetch: mockFetch().fetch });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain("browser");
  });

  it("VERSION matches package.json and jsr.json", () => {
    for (const file of ["package.json", "jsr.json"]) {
      const manifest = JSON.parse(readFileSync(join(__dirname, "..", file), "utf8")) as { version: string };
      expect(VERSION, file).toBe(manifest.version);
    }
  });
});
