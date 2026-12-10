// Runs the checks inside workerd (the Cloudflare Workers runtime) with Miniflare: node scripts/runtime/workers.mjs
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";
import { MOCK_API_KEY, startMockApi } from "./mock-api.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
// Listed explicitly: Miniflare's own import walker rejects the SDK's dynamic import of a computed specifier (the
// node:fs read for attachment paths), which deploy bundlers leave as is and workerd only reaches when a path is used.
const files = [
  join(here, "worker.mjs"),
  join(here, "checks.mjs"),
  ...readdirSync(join(root, "dist"))
    .filter((f) => f.endsWith(".js"))
    .map((f) => join(root, "dist", f)),
];
const api = await startMockApi();
const mf = new Miniflare({
  modulesRoot: root,
  modules: files.map((path) => ({ type: "ESModule", path: relative(root, path), contents: readFileSync(path, "utf8") })),
  compatibilityDate: "2026-01-01",
  bindings: { BASE_URL: api.url, API_KEY: MOCK_API_KEY },
});
try {
  const response = await mf.dispatchFetch("http://localhost/");
  const result = await response.json();
  if (!result.ok) throw new Error(result.error);
  for (const name of result.passed) console.log(`  ok ${name}`);
  console.log(`runtime smoke (Cloudflare Workers, workerd, ESM): ${result.passed.length} checks passed`);
} catch (error) {
  console.error("runtime smoke (Cloudflare Workers): FAILED");
  console.error(error);
  process.exitCode = 1;
} finally {
  await mf.dispose();
  await api.close();
}
