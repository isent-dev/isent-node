import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { Isent, renderReact } from "../src/react/index";
import { json, mockFetch } from "./helpers";

const Welcome = ({ name }: { name: string }) => createElement("p", null, `Welcome, ${name}!`);

function reactClient() {
  const { fetch, calls } = mockFetch(json({ id: "em_1" }));
  return { isent: new Isent("is_test_key", { fetch, baseUrl: "https://api.test/v1" }), calls };
}

describe("isent/react", () => {
  it("renders react into html and text on send", async () => {
    const { isent, calls } = reactClient();
    const { data } = await isent.emails.send({
      from: "a@x.dev",
      to: "b@y.dev",
      subject: "Hi",
      react: createElement(Welcome, { name: "Amira" }),
    });
    expect(data).toEqual({ id: "em_1" });
    const body = calls[0]!.body as Record<string, string>;
    expect(body.react).toBeUndefined();
    expect(body.html).toContain("<p>Welcome, Amira!</p>");
    expect(body.text).toBe("Welcome, Amira!");
    expect(calls[0]!.headers["idempotency-key"]).toBeDefined();
  });

  it("keeps a text you pass, and renders every email of a batch", async () => {
    const { isent, calls } = reactClient();
    await isent.emails.batch([
      { from: "a@x.dev", to: "b@y.dev", subject: "1", react: createElement(Welcome, { name: "A" }), text: "Custom" },
      { from: "a@x.dev", to: "c@y.dev", subject: "2", html: "<b>plain</b>" },
    ]);
    const [first, second] = calls[0]!.body as Record<string, string>[];
    expect(first!.html).toContain("Welcome, A!");
    expect(first!.text).toBe("Custom");
    expect(second).toEqual({ from: "a@x.dev", to: ["c@y.dev"], subject: "2", html: "<b>plain</b>" });
  });

  it("renderReact leaves params without react alone", async () => {
    expect(await renderReact({ html: "<p>x</p>", react: null })).toEqual({ html: "<p>x</p>" });
  });

  it("is the full client otherwise", () => {
    const { isent } = reactClient();
    expect(typeof isent.domains.list).toBe("function");
  });
});
