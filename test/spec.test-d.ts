import { describe, expectTypeOf, it } from "vitest";
import { SHAPES } from "./spec-coverage";

// spec-coverage.ts does not compile when the spec has a property or enum value the SDK types lack: `vitest run` fails
// on that type error too. spec.test.ts checks that every object, enum and query parameter of the spec is covered.
describe("the OpenAPI contract", () => {
  it("has every property and enum value in the SDK types", () => {
    expectTypeOf(SHAPES).not.toBeAny();
  });
});
