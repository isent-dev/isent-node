// The ESM build, through the package's own exports map: node scripts/runtime/esm.mjs (or bun).
import * as core from "isent";
import * as webhooks from "isent/webhooks";
import { main, runtimeName } from "./harness.mjs";

await main(`${runtimeName()}, ESM`, { ...core, ...webhooks });
