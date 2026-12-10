interface RandomSource {
  getRandomValues(bytes: Uint8Array): Uint8Array;
}

// A specifier in a variable, so bundlers for edge runtimes leave this import alone (they have the global one).
const NODE_CRYPTO = "node:crypto";

// CommonJS's module-scoped `require`; not defined in the ESM build or on edge runtimes.
declare const require: unknown;

// node:crypto's Web Crypto, loaded where the global one is missing (Node.js 18 without a flag).
let nodeRandom: RandomSource | undefined;
let loading: Promise<void> | undefined;

function webcrypto(module: unknown): RandomSource | undefined {
  const random = (module as { webcrypto?: Partial<RandomSource> } | undefined)?.webcrypto;
  return typeof random?.getRandomValues === "function" ? (random as RandomSource) : undefined;
}

// node:crypto's Web Crypto, loaded synchronously where that is possible: `process.getBuiltinModule` (Node.js 20.16+,
// 22.3+) or CommonJS's `require` (the CJS build on Node.js 18). Elsewhere the import in secureRandomReady() loads it.
function loadNodeRandomNow(): RandomSource | undefined {
  try {
    const proc = (globalThis as { process?: { getBuiltinModule?: unknown } }).process;
    if (typeof proc?.getBuiltinModule === "function") {
      const random = webcrypto((proc.getBuiltinModule as (id: string) => unknown)(NODE_CRYPTO));
      if (random) return random;
    }
    if (typeof require === "function") return webcrypto((require as (id: string) => unknown)(NODE_CRYPTO));
  } catch {
    // Not Node.js: the global crypto is the source.
  }
  return undefined;
}

function source(): RandomSource | undefined {
  const global = (globalThis as { crypto?: Partial<RandomSource> }).crypto;
  if (typeof global?.getRandomValues === "function") return global as RandomSource;
  nodeRandom ??= loadNodeRandomNow();
  return nodeRandom;
}

// Resolves once a cryptographic random source is ready: at once where `crypto.getRandomValues` is global, after
// loading node:crypto's Web Crypto on Node.js 18. Never falls back to `Math.random`.
export function secureRandomReady(): Promise<void> {
  if (source()) return Promise.resolve();
  loading ??= import(/* webpackIgnore: true */ /* @vite-ignore */ NODE_CRYPTO).then(
    (module: { webcrypto?: RandomSource }) => {
      if (typeof module.webcrypto?.getRandomValues === "function") nodeRandom = module.webcrypto;
    },
    () => {
      loading = undefined;
    },
  );
  return loading;
}

// Start loading now on Node.js 18, so that a uuidv7() call made later finds the source.
secureRandomReady();

/**
 * A UUID v7 (RFC 9562): 48-bit Unix milliseconds, then random bits from Web Crypto. Used as the default
 * Idempotency-Key. Throws when no cryptographic random source is available: only with the ESM build on Node.js 18,
 * until node:crypto has loaded, a moment after this module (the CommonJS build loads it at once).
 */
export function uuidv7(now: number = Date.now()): string {
  const random = source();
  if (!random) {
    throw new Error("isent: no cryptographic random source (crypto.getRandomValues) to generate an Idempotency-Key.");
  }
  const bytes = new Uint8Array(16);
  random.getRandomValues(bytes);
  let ms = now;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  bytes[6] = 0x70 | ((bytes[6] as number) & 0x0f);
  bytes[8] = 0x80 | ((bytes[8] as number) & 0x3f);
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
