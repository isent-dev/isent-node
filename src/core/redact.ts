const NODE_INSPECT = Symbol.for("nodejs.util.inspect.custom");
const DENO_INSPECT = Symbol.for("Deno.customInspect");

type Inspect = (value: unknown, options?: unknown) => string;

export function withShownDebug<T extends object>(data: T, shown: () => object, alsoJson = true): T {
  const hidden = (value: unknown) => ({ value, configurable: true, writable: true, enumerable: false });
  Object.defineProperties(data, {
    [NODE_INSPECT]: hidden(shown),
    [DENO_INSPECT]: hidden((inspect: Inspect, options: unknown) => inspect(shown(), options)),
    toString: hidden(() => JSON.stringify(shown())),
    ...(alsoJson ? { toJSON: hidden(shown) } : {}),
  });
  return data;
}

// Keeps a secret field (a new API key's `token`, a webhook's `signingSecret`) out of the object's string forms:
// `console.log`, `util.inspect` (Node, Bun), Deno's inspect, `toString` and `JSON.stringify` show it as "[redacted]".
export function redactSecret<T extends object>(data: T, field: string): T {
  return withShownDebug(data, () => ({ ...data, [field]: "[redacted]" }), true);
}

// The response, with its data's secret field redacted (see `redactSecret`).
export async function redacted<R>(response: Promise<R>, field: string): Promise<R> {
  const result = await response;
  const data = (result as { data?: unknown }).data;
  if (data && typeof data === "object") redactSecret(data, field);
  return result;
}
