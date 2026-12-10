// The ESM build, through the package's own exports map: node scripts/runtime/esm.mjs (or bun).
import * as core from "@isent/isent";
import * as webhooks from "@isent/isent/webhooks";
import { main, runtimeName } from "./harness.mjs";

await main(`${runtimeName()}, ESM`, { ...core, ...webhooks });
