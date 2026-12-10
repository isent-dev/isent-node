// Starts the mock API, runs the checks with the given build of the SDK and reports. Used by the Node, Bun and Deno
// entries (esm.mjs, cjs.cjs, deno.mjs).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runChecks } from "./checks.mjs";
import { MOCK_API_KEY, startMockApi } from "./mock-api.mjs";

export async function main(label, sdk) {
  const api = await startMockApi();
  const dir = mkdtempSync(join(tmpdir(), "isent-runtime-"));
  const file = join(dir, "hello.txt");
  writeFileSync(file, "hello");
  try {
    const passed = await runChecks(sdk, api.url, MOCK_API_KEY, file);
    for (const name of passed) console.log(`  ok ${name}`);
    console.log(`runtime smoke (${label}): ${passed.length} checks passed`);
  } catch (error) {
    console.error(`runtime smoke (${label}): FAILED`);
    console.error(error);
    process.exitCode = 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await api.close();
  }
}

export function runtimeName() {
  if (typeof Bun !== "undefined") return `Bun ${Bun.version}`;
  if (typeof Deno !== "undefined") return `Deno ${Deno.version.deno}`;
  return `Node ${process.versions.node}`;
}
