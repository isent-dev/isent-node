import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WEBHOOK_EVENT_TYPES } from "../src/index";
import { client, json } from "./helpers";
import { iterators, operations } from "./operations";
import { QUERIES, SHAPES } from "./spec-coverage";

// The SDK against the contract (openapi/isent.openapi.json): every operation, method, path, idempotency and
// pagination, the error names, and every object property, enum value and query parameter (spec-coverage.ts).
interface SchemaNode {
  $ref?: string;
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  enum?: unknown[];
  oneOf?: SchemaNode[];
  anyOf?: SchemaNode[];
  allOf?: SchemaNode[];
  additionalProperties?: boolean | SchemaNode;
}
interface SpecOperation {
  operationId: string;
  parameters?: { in: string; name: string; schema?: SchemaNode }[];
  requestBody?: { content: { "application/json": { schema: SchemaNode } } };
  "x-isent-pagination"?: unknown;
}
const spec = JSON.parse(readFileSync(join(__dirname, "../openapi/isent.openapi.json"), "utf8")) as {
  paths: Record<string, Record<string, SpecOperation>>;
  webhooks: Record<string, unknown>;
  components: { schemas: Record<string, SchemaNode> & { ApiError: { properties: { name: { enum: string[] } } } } };
};

/** Every inline object of the spec, by location (as spec-coverage.ts names them), and every enum in it. */
const objects = new Map<string, string[]>();
const enums: { location: string; property: string; values: unknown[] }[] = [];
function walk(node: SchemaNode | undefined, location: string): void {
  if (!node || node.$ref) return;
  if (node.properties) {
    objects.set(location, Object.keys(node.properties));
    for (const [name, property] of Object.entries(node.properties)) {
      const values = property.enum ?? property.items?.enum;
      if (values) enums.push({ location, property: name, values });
      walk(property, `${location}.${name}`);
    }
  }
  walk(node.items, `${location}[]`);
  for (const member of [...(node.oneOf ?? []), ...(node.anyOf ?? []), ...(node.allOf ?? [])]) walk(member, location);
  if (typeof node.additionalProperties === "object") walk(node.additionalProperties, `${location}{}`);
}
for (const [name, schema] of Object.entries(spec.components.schemas)) walk(schema, name);
for (const [path, item] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(item)) {
    walk(op.requestBody?.content["application/json"].schema, `${method.toUpperCase()} ${path}`);
  }
}

const specOps = Object.entries(spec.paths).flatMap(([path, item]) =>
  Object.entries(item).map(([method, op]) => ({ path, method: method.toUpperCase(), op })),
);

describe("the OpenAPI contract", () => {
  it("has a method for every operation, and no method without one", () => {
    expect(operations.map((o) => o.operationId).sort()).toEqual(specOps.map((o) => o.op.operationId).sort());
  });

  it.each(specOps.map((o) => [o.op.operationId, o] as const))("%s: method and path", (id, { path, method }) => {
    const op = operations.find((o) => o.operationId === id)!;
    expect(op.method).toBe(method);
    const pattern = new RegExp(`^${path.replace(/\{[^}]+\}/g, "[^/]+")}$`);
    expect(op.path).toMatch(pattern);
  });

  it("sends an Idempotency-Key exactly on the operations that take one", () => {
    const takesKey = specOps.filter((o) => o.op.parameters?.some((p) => p.in === "header" && p.name === "Idempotency-Key"));
    expect(takesKey.map((o) => o.op.operationId).sort()).toEqual(
      operations
        .filter((o) => o.idempotent)
        .map((o) => o.operationId)
        .sort(),
    );
  });

  it("offers iterate() exactly on the paginated operations", async () => {
    const paginated = specOps.filter((o) => o.op["x-isent-pagination"]).map((o) => o.op.operationId);
    expect(Object.keys(iterators).sort()).toEqual(paginated.sort());
    for (const [id, iterate] of Object.entries(iterators)) {
      const { isent, calls } = client([json({ object: "list", has_more: false, data: [] })]);
      for await (const _ of iterate(isent)) {
        // empty
      }
      expect(decodeURIComponent(calls[0]!.path)).toBe(operations.find((o) => o.operationId === id)!.path);
    }
  });

  it("knows every error name of the ApiError enum", () => {
    const source = readFileSync(join(__dirname, "../src/types/errors.ts"), "utf8");
    const block = source.slice(source.indexOf("export type ApiErrorName"), source.indexOf("export type ClientErrorName"));
    const names = [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    expect(names.sort()).toEqual([...spec.components.schemas.ApiError.properties.name.enum].sort());
  });

  it("knows every webhook event type", () => {
    expect([...WEBHOOK_EVENT_TYPES].sort()).toEqual(Object.keys(spec.webhooks).sort());
  });

  it("has an SDK type for every object in the spec (spec-coverage.ts checks their properties)", () => {
    expect([...SHAPES.keys()].sort()).toEqual([...objects.keys()].sort());
  });

  it.each(enums.map((e) => [`${e.location}.${e.property}`, e] as const))("%s: every enum value", (_, { location, property, values }) => {
    const known = SHAPES.get(location)?.[property];
    expect(known, "no enum witness in spec-coverage.ts").toBeDefined();
    expect(values.filter((value) => !known!.includes(value))).toEqual([]);
  });

  it("takes every query parameter, with every enum value", () => {
    const lists = specOps.filter((o) => o.op.parameters?.some((p) => p.in === "query"));
    expect([...QUERIES.keys()].sort()).toEqual(lists.map((o) => `${o.method} ${o.path}`).sort());
    for (const { path, method, op } of lists) {
      const sdk = QUERIES.get(`${method} ${path}`)!;
      for (const parameter of op.parameters!.filter((p) => p.in === "query")) {
        expect(sdk.names, `${method} ${path}`).toContain(parameter.name);
        const values = parameter.schema?.enum ?? [];
        expect(
          values.filter((value) => !sdk.enums[parameter.name]?.includes(value)),
          `${method} ${path} ${parameter.name}`,
        ).toEqual([]);
      }
    }
  });
});
