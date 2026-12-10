// The CommonJS build, through the package's own exports map: node scripts/runtime/cjs.cjs (or bun).
const core = require("@isent/isent");
const webhooks = require("@isent/isent/webhooks");

// Synchronously, right after require: the CommonJS build has a random source at once, even on Node.js 18.
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(core.uuidv7())) {
  throw new Error("check failed: uuidv7() right after require");
}

import("./harness.mjs").then(({ main, runtimeName }) => main(`${runtimeName()}, CJS`, { ...core, ...webhooks }));
