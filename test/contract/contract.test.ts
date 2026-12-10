/**
 * Runs the shared scenarios (tests/contract/scenarios.json) through the BUILT SDK (dist/) against a Prism mock of
 * openapi/isent.openapi.json. Prism validates every request against the contract and answers from its schemas.
 *
 *   bun run build && bun run test:contract
 *
 * Set ISENT_CONTRACT_URL to use a running mock instead of starting one.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type * as Sdk from "../../src/index";

const root = join(__dirname, "../..");
const specPath = join(root, "openapi/isent.openapi.json");

interface Scenario {
  name: string;
  operation: string;
  path?: Record<string, string>;
  query?: Record<string, unknown>;
  body?: unknown;
  keep?: string[];
  options?: { idempotency_key?: string; max_retries?: number; headers?: Record<string, string> };
  paginate?: { pages: number };
  expect: {
    status?: number;
    rejected?: boolean;
    data_keys?: string[];
    error?: { name: string; status_code?: number };
    attempts?: number;
    request_headers?: Record<string, string>;
    request_body?: unknown;
    response_headers?: Record<string, string>;
  };
}

interface Exchange {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: unknown;
  status: number;
}

const { scenarios } = JSON.parse(readFileSync(join(root, "tests/contract/scenarios.json"), "utf8")) as { scenarios: Scenario[] };
const spec = JSON.parse(readFileSync(specPath, "utf8")) as {
  paths: Record<string, Record<string, { operationId: string; requestBody?: unknown; parameters?: { in: string }[] }>>;
  components: { schemas: { ApiError: { properties: { name: { enum: string[] } } } } };
};
const apiErrorNames = new Set(spec.components.schemas.ApiError.properties.name.enum);
const operations = new Map(
  Object.entries(spec.paths).flatMap(([path, item]) => Object.values(item).map((op) => [op.operationId, { path, op }] as const)),
);

/** The scenario's wire (snake_case) input as SDK params: camelCase, except at the `keep` paths. */
function camel(value: unknown, keep: string[][] = []): unknown {
  if (Array.isArray(value)) {
    const rest = keep.filter((k) => k[0] === "*").map((k) => k.slice(1));
    return value.map((v) => camel(v, rest));
  }
  if (value === null || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const here = keep.filter((p) => p[0] === k || p[0] === "*");
    const key = k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
    out[key] = here.some((p) => p.length === 1)
      ? v
      : camel(
          v,
          here.map((p) => p.slice(1)),
        );
  }
  return out;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

let prism: ChildProcess | undefined;
let baseUrl = "";
let sdk: typeof Sdk;

beforeAll(async () => {
  sdk = (await import(join(__dirname, "../../dist/index.js"))) as typeof Sdk;
  const running = process.env.ISENT_CONTRACT_URL?.trim();
  if (running) {
    baseUrl = running.replace(/\/+$/, "");
    return;
  }
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  const bin = join(root, "node_modules/.bin/prism");
  prism = spawn(bin, ["mock", "--host", "127.0.0.1", "--port", String(port), specPath], { stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Prism did not start:\n${log}`)), 60_000);
    const onData = (chunk: Buffer) => {
      log += chunk.toString();
      if (log.includes("Prism is listening")) {
        clearTimeout(timer);
        resolve();
      }
    };
    prism?.stdout?.on("data", onData);
    prism?.stderr?.on("data", onData);
    prism?.once("exit", (code) => reject(new Error(`Prism exited (${code}):\n${log}`)));
  });
}, 90_000);

afterAll(() => {
  prism?.kill();
});

function recordingClient(scenario: Scenario) {
  const exchanges: Exchange[] = [];
  const fetch = async (input: string, init: RequestInit): Promise<Response> => {
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const response = await globalThis.fetch(input, init);
    exchanges.push({
      method: init.method ?? "GET",
      url: new URL(input),
      headers,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      status: response.status,
    });
    return response;
  };
  const isent = new sdk.Isent("is_test_contract", { baseUrl, fetch, maxRetries: scenario.options?.max_retries ?? 0 });
  return { isent, exchanges };
}

/** Calls the SDK method of an operation: path parameters in spec order, then the body or query, then options. */
function call(isent: Sdk.Isent, scenario: Scenario, extra: { iterate?: boolean } = {}) {
  const entry = operations.get(scenario.operation);
  if (!entry) throw new Error(`Unknown operation ${scenario.operation}`);
  const segments = scenario.operation.split(".");
  const last = segments.pop() as string;
  let target = isent as unknown as Record<string, unknown>;
  for (const s of segments) target = target[s] as Record<string, unknown>;
  const name = extra.iterate ? "iterate" : last === "delete" ? "remove" : last;
  const method = target[name] as (...args: unknown[]) => unknown;
  if (typeof method !== "function") throw new Error(`No SDK method for ${scenario.operation}`);
  const args: unknown[] = [...entry.path.matchAll(/\{([^}]+)\}/g)].map((m) => {
    const value = scenario.path?.[m[1] as string];
    if (value === undefined) throw new Error(`${scenario.name}: missing path parameter ${m[1]}`);
    return value;
  });
  const hasQuery = entry.op.parameters?.some((p) => p.in === "query");
  if (entry.op.requestBody)
    args.push(
      camel(
        scenario.body ?? {},
        (scenario.keep ?? []).map((k) => k.split(".")),
      ),
    );
  else if (hasQuery) args.push(camel(scenario.query ?? {}));
  const o = scenario.options ?? {};
  args.push({ idempotencyKey: o.idempotency_key, headers: o.headers });
  return method.apply(target, args);
}

const matches = (expected: Record<string, string>, actual: Record<string, string>) => {
  for (const [key, value] of Object.entries(expected)) {
    const got = actual[key.toLowerCase()];
    if (value === "$present") expect(got, key).toBeDefined();
    else if (value === "$absent") expect(got, key).toBeUndefined();
    else expect(got, key).toBe(value);
  }
};

describe("contract scenarios (Prism)", () => {
  it.each(scenarios.map((s) => [s.name, s] as const))("%s", async (_, scenario) => {
    const { isent, exchanges } = recordingClient(scenario);
    const want = scenario.expect;

    if (scenario.paginate) {
      const iterator = call(isent, scenario, { iterate: true }) as AsyncGenerator<{ id: string }>;
      const ids: string[] = [];
      for await (const item of iterator) {
        ids.push(item.id);
        if (exchanges.length >= scenario.paginate.pages) break;
      }
      expect(exchanges).toHaveLength(want.attempts ?? scenario.paginate.pages);
      for (const [i, exchange] of exchanges.entries()) {
        expect(exchange.status).toBe(want.status);
        if (i > 0) expect(exchange.url.searchParams.get("after"), "after is the last id of the previous page").toBe(ids[ids.length - 1]);
        expect(exchange.url.searchParams.get("limit")).toBe(String(scenario.query?.limit));
      }
      return;
    }

    const result = (await call(isent, scenario)) as Sdk.IsentResponse<Record<string, unknown>>;
    if (want.rejected) {
      // Refused before sending: an IsentError named validation_error, with no status code.
      expect(exchanges).toHaveLength(want.attempts ?? 0);
      expect(result.error).toBeInstanceOf(sdk.IsentError);
      expect(result.error?.name).toBe("validation_error");
      expect(result.error?.statusCode).toBeNull();
      return;
    }
    const final = exchanges[exchanges.length - 1];
    expect(final, "a request was sent").toBeDefined();
    expect(final?.status).toBe(want.status);
    expect(exchanges).toHaveLength(want.attempts ?? 1);
    if (want.error) {
      expect(result.error).toBeInstanceOf(sdk.IsentError);
      if (want.error.name === "$api_error") expect(apiErrorNames.has(result.error?.name as string), result.error?.name).toBe(true);
      else expect(result.error?.name).toBe(want.error.name);
      if (want.error.status_code !== undefined) expect(result.error?.statusCode).toBe(want.error.status_code);
    } else {
      expect(result.error, result.error?.message).toBeNull();
      for (const key of want.data_keys ?? []) expect(result.data).toHaveProperty(Object.keys(camel({ [key]: 1 }) as object)[0] as string);
    }
    if (want.request_headers) matches(want.request_headers, final?.headers ?? {});
    if (want.request_body !== undefined) expect(final?.body).toEqual(want.request_body);
    if (want.response_headers) matches(want.response_headers, result.headers ?? {});
    if (exchanges.length > 1) {
      const keys = new Set(exchanges.map((e) => e.headers["idempotency-key"]));
      expect(keys.size, "retries reuse the Idempotency-Key").toBe(1);
    }
  });
});
