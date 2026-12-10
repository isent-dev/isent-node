// The ESM build on Deno: deno run --allow-net --allow-env --allow-read scripts/runtime/deno.mjs
// Deno does not resolve a package's own name, so this imports the files the exports map points to.
import * as core from "../../dist/index.js";
import * as webhooks from "../../dist/webhooks.js";
import { main, runtimeName } from "./harness.mjs";

await main(`${runtimeName()}, ESM`, { ...core, ...webhooks });
