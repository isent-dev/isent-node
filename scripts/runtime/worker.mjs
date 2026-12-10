// The Workers entry (run by workers.mjs in workerd through Miniflare): the ESM build with no Node APIs.
import * as core from "../../dist/index.js";
import * as webhooks from "../../dist/webhooks.js";
import { runChecks } from "./checks.mjs";

export default {
  async fetch(_request, env) {
    try {
      const passed = await runChecks({ ...core, ...webhooks }, env.BASE_URL, env.API_KEY);
      return Response.json({ ok: true, passed });
    } catch (error) {
      return Response.json({ ok: false, error: String(error?.stack ?? error) }, { status: 500 });
    }
  },
};
