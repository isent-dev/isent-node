import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    webhooks: "src/webhooks/index.ts",
    react: "src/react/index.ts",
    nodemailer: "src/nodemailer/index.ts",
  },
  format: ["esm", "cjs"],
  platform: "neutral",
  target: "es2022",
  dts: true,
  // Keep API docs in the declarations and omit duplicate copies from runtime bundles.
  outputOptions: { comments: { jsdoc: false } },
  clean: true,
});
