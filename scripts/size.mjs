// Bundle budget: the gzipped size of each entry with the chunks it imports (dependencies excluded).
// The core entry must stay under 15.5 kB. Run after `bun run build`.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const budgets = { "index.js": 15_500, "webhooks.js": 5_000, "react.js": 16_000, "nodemailer.js": 17_000 };

function closure(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  const source = readFileSync(join(dist, file), "utf8");
  for (const [, spec] of source.matchAll(/(?:import|export)\s[^;]*?from\s*"(\.\/[^"]+)"/g)) closure(spec.slice(2), seen);
  return seen;
}

let failed = false;
for (const [entry, budget] of Object.entries(budgets)) {
  const files = [...closure(entry)];
  const source = files.map((f) => readFileSync(join(dist, f))).join("\n");
  const gzipped = gzipSync(source, { level: 9 }).length;
  const ok = gzipped <= budget;
  failed ||= !ok;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${entry.padEnd(12)} ${(gzipped / 1000).toFixed(2)} kB gzipped (budget ${budget / 1000} kB, ${files.length} files)`,
  );
}
process.exit(failed ? 1 : 0);
