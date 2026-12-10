import { Isent, type IsentOptions } from "../src/index";

export interface Call {
  method: string;
  url: URL;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: unknown;
  redirect: RequestRedirect | undefined;
}

type Reply = Response | Error | ((call: Call) => Response | Error | Promise<Response | Error>);

export function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...init.headers }, ...init });
}

/** A fetch that records calls and answers from `replies` in order (the last one repeats). */
export function mockFetch(...replies: Reply[]) {
  const calls: Call[] = [];
  const fetch = async (input: string, init: RequestInit): Promise<Response> => {
    const url = new URL(input);
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const call: Call = {
      method: init.method ?? "GET",
      url,
      path: url.pathname.replace(/^\/v1/, ""),
      query: Object.fromEntries(url.searchParams),
      headers,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      redirect: init.redirect,
    };
    calls.push(call);
    const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
    if (reply === undefined) return json({});
    const answer = typeof reply === "function" ? await reply(call) : reply;
    if (answer instanceof Error) throw answer;
    return answer.clone();
  };
  return { fetch, calls };
}

export function client<T extends boolean = false>(replies: Reply[] = [json({})], options: IsentOptions<T> = {}) {
  const mock = mockFetch(...replies);
  const isent = new Isent<T>("is_test_key", { baseUrl: "https://api.test/v1", fetch: mock.fetch, ...options });
  return { isent, calls: mock.calls };
}
