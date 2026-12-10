// A tiny stand-in for the isent API (node:http, so it runs on Node, Bun and Deno) for the runtime smoke tests.
import { createServer } from "node:http";

const KEY = "is_test_runtime";

const email = (id) => ({
  object: "email",
  id,
  from: "Acme <hello@mail.acme.com>",
  to: ["amira@example.com"],
  cc: [],
  bcc: [],
  reply_to: [],
  subject: "Runtime smoke",
  tags: [],
  attachments: [],
  status: "delivered",
  last_event: "delivered",
  broadcast_id: null,
  template_id: null,
  created_at: "2026-01-01T00:00:00.000Z",
  scheduled_at: null,
  sent_at: "2026-01-01T00:00:01.000Z",
  error: null,
  html: null,
  text: "Hi",
  events: [{ type: "delivered", occurred_at: "2026-01-01T00:00:02.000Z", data: { smtp_response: "250 OK" } }],
});

/** Starts the mock on a free port. Resolves `{ url, close }`; `url` ends in /v1. */
export function startMockApi() {
  const seenKeys = new Map();
  let flaky = 0;
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const send = (status, body, headers = {}) => {
        res.writeHead(status, { "content-type": "application/json", "x-request-id": "req_runtime", ...headers });
        res.end(JSON.stringify(body));
      };
      if (req.headers.authorization !== `Bearer ${KEY}`)
        return send(401, { statusCode: 401, name: "invalid_api_key", message: "Bad key." });
      if (!String(req.headers["user-agent"] ?? "").startsWith("isent-typescript/")) {
        return send(400, { statusCode: 400, name: "validation_error", message: "No SDK user agent." });
      }
      const route = `${req.method} ${url.pathname}`;
      if (route === "POST /v1/emails") {
        const key = req.headers["idempotency-key"];
        if (!key) return send(400, { statusCode: 400, name: "invalid_idempotency_key", message: "No key." });
        const body = JSON.parse(raw);
        if (
          body.reply_to?.[0] !== "support@acme.com" ||
          body.attachments?.[0]?.content !== "aGVsbG8=" ||
          body.headers?.["X-Entity_Ref"] !== "1"
        ) {
          return send(422, { statusCode: 422, name: "validation_error", message: `Unexpected body ${raw}` });
        }
        const replay = seenKeys.has(key);
        seenKeys.set(key, true);
        return send(200, { id: "em_1" }, replay ? { "idempotent-replayed": "true" } : {});
      }
      if (route === "GET /v1/emails/em_1") return send(200, email("em_1"));
      if (route === "GET /v1/contacts") {
        const after = url.searchParams.get("after");
        const contact = (id) => ({
          object: "contact",
          id,
          email: `${id}@example.com`,
          first_name: null,
          last_name: null,
          unsubscribed: false,
          properties: { plan_tier: "pro" },
          created_at: "t",
          updated_at: "t",
        });
        if (!after) return send(200, { object: "list", has_more: true, data: [contact("con_3"), contact("con_2")] });
        if (after === "con_2") return send(200, { object: "list", has_more: false, data: [contact("con_1")] });
        return send(422, { statusCode: 422, name: "validation_error", message: `Unexpected after ${after}` });
      }
      if (route === "GET /v1/domains") {
        flaky += 1;
        if (flaky === 1)
          return send(503, { statusCode: 503, name: "internal_server_error", message: "Try again." }, { "retry-after": "0" });
        return send(200, { object: "list", has_more: false, data: [] });
      }
      if (route === "POST /v1/domains") return send(409, { statusCode: 409, name: "conflict", message: "Already added." });
      return send(404, { statusCode: 404, name: "not_found", message: `No route ${route}` });
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ url: `http://127.0.0.1:${port}/v1`, close: () => new Promise((done) => server.close(() => done())) });
    });
  });
}

export const MOCK_API_KEY = KEY;
