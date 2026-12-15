import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { format, inspect } from "node:util";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { encodeAttachments } from "../src/core/attachments";
import { bytesToBase64 } from "../src/core/base64";
import type { FetchLike } from "../src/core/http";
import { attachmentFromUrl, encodeAttachment, IsentError, toBase64 } from "../src/index";
import { type Call, client, json } from "./helpers";

const dir = mkdtempSync(join(tmpdir(), "isent-attachments-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const bytes = new TextEncoder().encode("hello, isent");
const b64 = Buffer.from(bytes).toString("base64");
const email = { from: "a@x.dev", to: "b@y.dev", subject: "Files", text: "See attached." };

describe("toBase64", () => {
  it("encodes every kind of content", async () => {
    expect(await toBase64(b64)).toBe(b64);
    expect(await toBase64(bytes)).toBe(b64);
    expect(await toBase64(Buffer.from(bytes))).toBe(b64);
    expect(await toBase64(bytes.buffer.slice(0))).toBe(b64);
    expect(await toBase64(new Blob([bytes]))).toBe(b64);
    const view = new DataView(new Uint8Array([0, ...bytes, 0]).buffer, 1, bytes.length);
    expect(await toBase64(view as unknown as Uint8Array)).toBe(b64);
  });

  it("encodes large content in chunks", () => {
    const big = new Uint8Array(200_000).map((_, i) => i % 251);
    expect(bytesToBase64(big)).toBe(Buffer.from(big).toString("base64"));
  });

  it("rejects anything else", async () => {
    await expect(toBase64(42 as unknown as string)).rejects.toThrow(TypeError);
  });
});

describe("encodeAttachment", () => {
  it("takes the name and type of a File", async () => {
    const file = new File([bytes], "notes.txt", { type: "text/plain" });
    expect(await encodeAttachment({ content: file })).toEqual({ filename: "notes.txt", content: b64, contentType: "text/plain" });
    expect(await encodeAttachment({ content: file, filename: "x.md", contentType: "text/markdown" })).toEqual({
      filename: "x.md",
      content: b64,
      contentType: "text/markdown",
    });
  });

  it("reads a file path, naming it after the file", async () => {
    const path = join(dir, "invoice.pdf");
    writeFileSync(path, bytes);
    expect(await encodeAttachment({ path })).toEqual({ filename: "invoice.pdf", content: b64 });
    expect(await encodeAttachment({ path, filename: "renamed.pdf", contentType: "application/pdf" })).toEqual({
      filename: "renamed.pdf",
      content: b64,
      contentType: "application/pdf",
    });
  });

  it("fetches a URL, with its name and content type", async () => {
    const requests: string[] = [];
    const fetch = async (url: string) => {
      requests.push(url);
      return new Response(bytes, { headers: { "content-type": "application/pdf; name=x" } });
    };
    const result = await encodeAttachment({ url: "https://files.test/a/Q3%20report.pdf?sig=1" }, fetch);
    expect(result).toEqual({ filename: "Q3 report.pdf", content: b64, contentType: "application/pdf" });
    expect(requests).toEqual(["https://files.test/a/Q3%20report.pdf?sig=1"]);
    const plain = async () => new Response(bytes);
    expect(await encodeAttachment({ url: new URL("https://files.test/x.bin"), filename: "y.bin" }, plain)).toEqual({
      filename: "y.bin",
      content: b64,
    });
  });

  it.each([
    ["a missing file", { path: join(dir, "nope.txt") }, /Could not read the attachment/],
    ["a relative URL", { url: "/x.pdf" }, /not an absolute URL/],
    ["content without a filename", { content: bytes }, /needs a `filename`/],
    ["a URL without a name", { url: "https://files.test/" }, /needs a `filename`/],
    ["no source", { filename: "x" }, /needs `content`, `path` or `url`/],
    ["unsupported content", { filename: "x", content: 42 }, /base64 string/],
  ])("rejects %s with invalid_attachment", async (_, attachment, message) => {
    const fetch = async () => new Response("");
    await expect(encodeAttachment(attachment as never, fetch)).rejects.toMatchObject({
      name: "invalid_attachment",
      statusCode: null,
      message: expect.stringMatching(message),
    });
  });

  it.each(["file:///etc/passwd", "data:text/plain,hi", "ftp://files.test/a.pdf", "javascript:alert(1)"])(
    "refuses the URL %s without fetching it",
    async (url) => {
      const fetch = vi.fn(async () => new Response(bytes));
      await expect(encodeAttachment({ url, filename: "a.txt" }, fetch)).rejects.toMatchObject({
        name: "invalid_attachment",
        message: expect.stringContaining("not an http(s) URL"),
      });
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("follows redirects to http(s) itself, and asks fetch not to", async () => {
    const seen: [string, RequestRedirect | undefined][] = [];
    const fetch = async (url: string, init: RequestInit) => {
      seen.push([url, init.redirect]);
      if (url === "https://files.test/a.pdf") return new Response(null, { status: 302, headers: { location: "/b.pdf" } });
      if (url === "https://files.test/b.pdf") return new Response(null, { status: 301, headers: { location: "https://cdn.test/c.pdf" } });
      return new Response(bytes, { headers: { "content-type": "application/pdf" } });
    };
    expect(await encodeAttachment({ url: "https://files.test/a.pdf" }, fetch)).toEqual({
      filename: "a.pdf",
      content: b64,
      contentType: "application/pdf",
    });
    expect(seen).toEqual([
      ["https://files.test/a.pdf", "manual"],
      ["https://files.test/b.pdf", "manual"],
      ["https://cdn.test/c.pdf", "manual"],
    ]);
  });

  it.each([
    ["another scheme", "https://files.test/a.pdf", "file:///etc/passwd"],
    ["https to http", "https://files.test/a.pdf", "http://files.test/a.pdf"],
  ])("refuses a redirect to %s", async (_, start, location) => {
    const fetch = vi.fn(async () => new Response(null, { status: 302, headers: { location } }));
    await expect(encodeAttachment({ url: start }, fetch)).rejects.toMatchObject({
      name: "invalid_attachment",
      message: expect.stringContaining("which is not followed"),
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("stops after 10 redirects", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 302, headers: { location: "/again" } }));
    await expect(encodeAttachment({ url: "http://files.test/a.pdf" }, fetch)).rejects.toMatchObject({
      name: "invalid_attachment",
      message: expect.stringContaining("more than 10 redirects"),
    });
    expect(fetch).toHaveBeenCalledTimes(11);
  });

  it("refuses a redirect the runtime hides (browsers)", async () => {
    const opaque = { type: "opaqueredirect", status: 0, ok: false, headers: new Headers(), body: null } as unknown as Response;
    await expect(encodeAttachment({ url: "https://files.test/a.pdf" }, async () => opaque)).rejects.toMatchObject({
      name: "invalid_attachment",
      message: expect.stringContaining("redirects"),
    });
  });

  it("stops reading past the API's 3 MB limit", async () => {
    const limit = 3 * 1024 * 1024;
    let pulled = 0;
    let cancelled = false;
    const endless = () =>
      new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled += 65_536;
          controller.enqueue(new Uint8Array(65_536));
        },
        cancel() {
          cancelled = true;
        },
      });
    await expect(encodeAttachment({ url: "https://files.test/big.bin" }, async () => new Response(endless()))).rejects.toMatchObject({
      name: "invalid_attachment",
      message: "The attachment https://files.test is larger than 3 MB, the API's limit for an email's attachments.",
    });
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(limit + 4 * 65_536);

    const declared = new Response(new Uint8Array(10), { headers: { "content-length": String(limit + 1) } });
    await expect(encodeAttachment({ url: "https://files.test/big.bin" }, async () => declared)).rejects.toMatchObject({
      message: expect.stringContaining("larger than 3 MB"),
    });

    const exact = await encodeAttachment({ url: "https://files.test/ok.bin" }, async () => new Response(new Uint8Array(limit)));
    expect(Buffer.from(exact.content, "base64").byteLength).toBe(limit);
  });

  it("keeps user info, path tokens, query and fragment of a URL out of every error and cause chain", async () => {
    const url = "https://user:pa55word@files.test/dl/tok_path_secret/a.pdf?X-Signature=SECRETSIG#frag";
    const hopUrl = "https://hopuser:hoppass@cdn.test/dl/tok_hop_path/b.pdf?X-Hop-Sig=HOPSECRET#hopfrag";
    const clean = "https://files.test";
    const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });
    const collectCauses = (err: unknown): string => {
      const parts: string[] = [];
      let cur: unknown = err;
      while (cur && typeof cur === "object") {
        parts.push(cur instanceof Error ? `${cur.name}: ${cur.message}` : JSON.stringify(cur));
        cur = (cur as { cause?: unknown }).cause;
      }
      return parts.join(" -> ");
    };
    const failing: [string, FetchLike][] = [
      ["HTTP 404", async () => new Response("", { status: 404 })],
      [
        "fetch error quoting URL with raw cause",
        async () => Promise.reject(new TypeError("fetch failed", { cause: new Error(`connect ${url}`) })),
      ],
      [
        "redirect hop error quoting signed hop URL and parenthesized/relative suffixes",
        async (target) =>
          target === url
            ? redirect(hopUrl)
            : Promise.reject(
                new TypeError(`hop https://cdn.test/file_(1).pdf?X-Sig=PAREN_SECRET (/file_(1).pdf?X-Rel=REL_SECRET) ${hopUrl} failed`, {
                  cause: new Error(`socket ${hopUrl}`),
                }),
              ),
      ],
      [
        "injected fetch throwing IsentError with raw URL and cause",
        async () =>
          Promise.reject(
            new IsentError({
              name: "network_error",
              message: `custom fetch leaked ${url}`,
              statusCode: null,
              cause: new Error(`cause ${url}`),
            }),
          ),
      ],
      ["too large", async () => new Response(new Uint8Array(4 * 1024 * 1024))],
      ["redirect to ftp", async () => redirect("ftp://files.test/a.pdf")],
      ["redirect loop", async () => redirect(url)],
      ["opaque redirect", async () => Object.defineProperty(new Response(null), "type", { value: "opaqueredirect" })],
    ];
    for (const [name, fetch] of failing) {
      const error = (await encodeAttachment({ url }, fetch).catch((e: unknown) => e)) as Error & { cause?: unknown };
      expect(error, name).toMatchObject({ name: "invalid_attachment" });
      expect(error.cause, name).toBeUndefined();
      expect(error.message, name).toContain(clean);
      const chainText = collectCauses(error);
      for (const secret of [
        "pa55word",
        "user:",
        "tok_path_secret",
        "a.pdf",
        "SECRETSIG",
        "frag",
        "hopuser",
        "hoppass",
        "tok_hop_path",
        "HOPSECRET",
        "hopfrag",
        "PAREN_SECRET",
        "REL_SECRET",
      ]) {
        expect(chainText, name).not.toContain(secret);
      }
    }
    const slow = (await encodeAttachment(
      { url },
      (_, init) => new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new Error(`aborted ${url}`)))),
      {
        timeout: 1,
      },
    ).catch((e: unknown) => e)) as Error & { cause?: unknown };
    expect(slow).toMatchObject({ name: "timeout" });
    expect(slow.cause).toBeUndefined();
    expect(collectCauses(slow)).not.toContain("SECRETSIG");
    for (const bad of [
      "/a.pdf?token=SECRETSIG",
      "data:text/plain;base64,SECRETSIG",
      "ftp://user:pa55word@files.test/a.pdf?sig=SECRETSIG",
    ]) {
      const error = (await encodeAttachment({ url: bad, filename: "a" }).catch((e: unknown) => e)) as Error & { cause?: unknown };
      expect(error.cause).toBeUndefined();
      expect(collectCauses(error)).not.toContain("SECRETSIG");
      expect(collectCauses(error)).not.toContain("pa55word");
    }

    // Local file-read and inline-content conversion errors are static and cause-free (no local path, raw message, or cause).
    const localPathErr = (await encodeAttachment({ path: join(dir, "missing-SECRETSIG.pdf") }).catch((e: unknown) => e)) as Error & {
      cause?: unknown;
    };
    expect(localPathErr).toMatchObject({
      name: "invalid_attachment",
      message: "Could not read the attachment file.",
    });
    expect(localPathErr.cause).toBeUndefined();
    expect(collectCauses(localPathErr)).not.toContain("SECRETSIG");

    class FailingBlob extends Blob {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return Promise.reject(new Error("blob read /private/SECRETSIG", { cause: new Error("inner SECRETSIG") }));
      }
    }
    const inlineBlobErr = (await encodeAttachment({ filename: "a.bin", content: new FailingBlob(["x"]) }).catch(
      (e: unknown) => e,
    )) as Error & {
      cause?: unknown;
    };
    expect(inlineBlobErr).toMatchObject({
      name: "invalid_attachment",
      message: "Could not read the attachment content.",
    });
    expect(inlineBlobErr.cause).toBeUndefined();
    expect(collectCauses(inlineBlobErr)).not.toContain("SECRETSIG");

    const throwingNameBlob = new Blob(["x"]);
    Object.defineProperty(throwingNameBlob, "name", {
      get() {
        throw new Error("getter name SECRETSIG", { cause: new Error("inner getter SECRETSIG") });
      },
    });
    const throwingTypeBlob = new Blob(["x"]);
    Object.defineProperty(throwingTypeBlob, "type", {
      get() {
        throw new Error("getter type SECRETSIG", { cause: new Error("inner getter SECRETSIG") });
      },
    });
    for (const badMetaBlob of [throwingNameBlob, throwingTypeBlob]) {
      const metaErr = (await encodeAttachment({ content: badMetaBlob }).catch((e: unknown) => e)) as Error & { cause?: unknown };
      expect(metaErr).toMatchObject({
        name: "invalid_attachment",
        message: "Could not read the attachment content.",
      });
      expect(metaErr.cause).toBeUndefined();
      expect(collectCauses(metaErr)).not.toContain("SECRETSIG");

      const sendClient = client([json({ id: "em_1" })]);
      const sent = await sendClient.isent.emails.send({ ...email, attachments: [{ content: badMetaBlob }] });
      expect(sent.data).toBeNull();
      expect(sent.error).toMatchObject({
        name: "invalid_attachment",
        message: "Could not read the attachment content.",
      });
      expect(collectCauses(sent.error)).not.toContain("SECRETSIG");
      expect(sendClient.calls).toHaveLength(0);
    }

    // Throwing getters on `attachment.content` (or other attachment properties) are read inside the sanitizing boundary,
    // never read twice, and converted to static, cause-free `invalid_attachment` in both encodeAttachment and emails.send.
    for (const prop of ["content", "filename", "contentType", "contentId", "path", "url"] as const) {
      let getterReads = 0;
      const poisonAttachment = { filename: "ok.txt", content: "YWJj" } as Record<string, unknown>;
      Object.defineProperty(poisonAttachment, prop, {
        enumerable: true,
        get() {
          getterReads += 1;
          throw new Error(`getter ${prop} SECRETSIG`, { cause: new Error(`inner ${prop} SECRETSIG`) });
        },
      });
      const propErr = (await encodeAttachment(poisonAttachment as never).catch((e: unknown) => e)) as Error & { cause?: unknown };
      expect(getterReads).toBe(1);
      expect(propErr).toMatchObject({
        name: "invalid_attachment",
        message: "Could not read the attachment content.",
      });
      expect(propErr.cause).toBeUndefined();
      expect(collectCauses(propErr)).not.toContain("SECRETSIG");

      getterReads = 0;
      const sendClient = client([json({ id: "em_1" })]);
      const sent = await sendClient.isent.emails.send({ ...email, attachments: [poisonAttachment as never] });
      expect(getterReads).toBe(1);
      expect(sent.data).toBeNull();
      expect(sent.error).toMatchObject({
        name: "invalid_attachment",
        message: "Could not read the attachment content.",
      });
      expect(collectCauses(sent.error)).not.toContain("SECRETSIG");
      expect(sendClient.calls).toHaveLength(0);
    }

    let contentReads = 0;
    const singleReadAttachment = {
      filename: "once.txt",
      get content() {
        contentReads += 1;
        return new Uint8Array([1, 2, 3]);
      },
    };
    const encodedOnce = await encodeAttachment(singleReadAttachment);
    expect(contentReads).toBe(1);
    expect(encodedOnce.filename).toBe("once.txt");

    // Hostile Proxy objects throwing from [[GetPrototypeOf]] during `instanceof` checks (either as inline `content` or as a
    // download `fetchImpl` rejection reason) are caught inside the sanitizing boundary and never propagate raw proxy errors.
    const hostileProtoProxy = new Proxy(
      {},
      {
        getPrototypeOf() {
          throw new Error("proxy proto SECRETSIG", { cause: new Error("inner proxy SECRETSIG") });
        },
      },
    );
    const proxyContentErr = (await encodeAttachment({ filename: "p.bin", content: hostileProtoProxy as never }).catch(
      (e: unknown) => e,
    )) as Error & { cause?: unknown };
    expect(proxyContentErr).toMatchObject({
      name: "invalid_attachment",
      message: "Could not read the attachment content.",
    });
    expect(proxyContentErr.cause).toBeUndefined();
    expect(collectCauses(proxyContentErr)).not.toContain("SECRETSIG");

    const proxyFetchErr = (await encodeAttachment({ url }, async () => {
      throw hostileProtoProxy;
    }).catch((e: unknown) => e)) as Error & { cause?: unknown };
    expect(proxyFetchErr).toMatchObject({
      name: "invalid_attachment",
      message: `Could not fetch the attachment ${clean}.`,
    });
    expect(proxyFetchErr.cause).toBeUndefined();
    expect(collectCauses(proxyFetchErr)).not.toContain("SECRETSIG");

    // An external IsentError thrown by an injected fetchImpl is NOT trusted across the download boundary and cannot carry
    // free-form text or cause through fetchUrl.
    const externalErr = new IsentError({
      name: "invalid_attachment",
      message: "external SECRETSIG",
      statusCode: null,
      cause: new Error("cause SECRETSIG"),
    });
    const crossed = (await encodeAttachment({ url }, async () => {
      throw externalErr;
    }).catch((e: unknown) => e)) as Error & { cause?: unknown };
    expect(crossed).toMatchObject({
      name: "invalid_attachment",
      message: `Could not fetch the attachment ${clean}.`,
    });
    expect(crossed.cause).toBeUndefined();
    expect(collectCauses(crossed)).not.toContain("SECRETSIG");

    const poisonedStatus = (await encodeAttachment({ url }, async () => {
      return { ok: false, status: `500 ${url}` as unknown as number, headers: new Headers() } as Response;
    }).catch((e: unknown) => e)) as Error & { cause?: unknown };
    expect(poisonedStatus).toMatchObject({
      name: "invalid_attachment",
      message: `Could not fetch the attachment ${clean}.`,
    });
    expect(collectCauses(poisonedStatus)).not.toContain("SECRETSIG");

    // Outer `params.attachments` getters, Proxy arrays, and spoofed IsentErrors thrown while snapshotting `attachments`
    // are read once and sanitized in both `encodeAttachments` and `emails.send`.
    for (const makeThrown of [
      () => new Error("outer attachments getter SECRETSIG", { cause: new Error("outer cause SECRETSIG") }),
      () =>
        new IsentError({
          name: "invalid_attachment",
          message: "spoofed outer SECRETSIG",
          statusCode: null,
          cause: new Error("spoofed cause SECRETSIG"),
        }),
    ]) {
      let outerReads = 0;
      const poisonParams = { ...email } as Record<string, unknown>;
      Object.defineProperty(poisonParams, "attachments", {
        enumerable: true,
        get() {
          outerReads += 1;
          throw makeThrown();
        },
      });
      const encErr = (await encodeAttachments(poisonParams as never).catch((e: unknown) => e)) as Error & { cause?: unknown };
      expect(outerReads).toBe(1);
      expect(encErr).toMatchObject({
        name: "invalid_attachment",
        message: "Could not read the email attachments.",
      });
      expect(encErr.cause).toBeUndefined();
      expect(collectCauses(encErr)).not.toContain("SECRETSIG");

      outerReads = 0;
      const sendClient = client([json({ id: "em_1" })]);
      const sent = await sendClient.isent.emails.send(poisonParams as never);
      expect(outerReads).toBe(1);
      expect(sent.data).toBeNull();
      expect(sent.error).toMatchObject({
        name: "invalid_attachment",
        message: "Could not read the email attachments.",
      });
      expect(collectCauses(sent.error)).not.toContain("SECRETSIG");
      expect(sendClient.calls).toHaveLength(0);
    }

    const proxyAttachments = new Proxy([{ filename: "ok.txt", content: "YWJj" }], {
      get(target, prop, receiver) {
        if (prop === "0") {
          throw new IsentError({
            name: "invalid_attachment",
            message: "proxy element SECRETSIG",
            statusCode: null,
            cause: new Error("proxy cause SECRETSIG"),
          });
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const proxySendClient = client([json({ id: "em_1" })]);
    const proxySent = await proxySendClient.isent.emails.send({ ...email, attachments: proxyAttachments });
    expect(proxySent.data).toBeNull();
    expect(proxySent.error).toMatchObject({
      name: "invalid_attachment",
      message: "Could not read the email attachments.",
    });
    expect(collectCauses(proxySent.error)).not.toContain("SECRETSIG");
    expect(proxySendClient.calls).toHaveLength(0);

    // A previously issued SDK IsentError whose diagnostic fields were mutated by caller code is NOT trusted on a
    // subsequent call (whether re-thrown from an outer `attachments` getter, an item getter, or `fetchImpl`).
    const issued = (await encodeAttachment({ path: join(dir, "missing-issued.pdf") }).catch((e: unknown) => e)) as IsentError;
    expect(issued).toBeInstanceOf(IsentError);
    issued.message = "mutated https://files.test/a.pdf?sig=SECRETSIG";
    (issued as { cause?: unknown }).cause = new Error("mutated cause SECRETSIG");

    const replayOuterParams = { ...email } as Record<string, unknown>;
    Object.defineProperty(replayOuterParams, "attachments", {
      enumerable: true,
      get() {
        throw issued;
      },
    });
    const replayedEncErr = (await encodeAttachments(replayOuterParams as never).catch((e: unknown) => e)) as IsentError;
    expect(replayedEncErr).not.toBe(issued);
    expect(replayedEncErr).toMatchObject({
      name: "invalid_attachment",
      message: "Could not read the email attachments.",
    });
    expect((replayedEncErr as Error).cause).toBeUndefined();
    expect(collectCauses(replayedEncErr)).not.toContain("SECRETSIG");

    const replaySendClient = client([json({ id: "em_1" })]);
    const replayedSent = await replaySendClient.isent.emails.send(replayOuterParams as never);
    expect(replayedSent.error).not.toBe(issued);
    expect(replayedSent.error).toMatchObject({
      name: "invalid_attachment",
      message: "Could not read the email attachments.",
    });
    expect(collectCauses(replayedSent.error)).not.toContain("SECRETSIG");
    expect(replaySendClient.calls).toHaveLength(0);

    const replayItem = {
      filename: "x.txt",
      get content() {
        throw issued;
      },
    };
    const replayedItemErr = (await encodeAttachment(replayItem as never).catch((e: unknown) => e)) as IsentError;
    expect(replayedItemErr).not.toBe(issued);
    expect(replayedItemErr).toMatchObject({
      name: "invalid_attachment",
      message: "Could not read the attachment content.",
    });
    expect(collectCauses(replayedItemErr)).not.toContain("SECRETSIG");

    const replayedFetchErr = (await encodeAttachment({ url }, async () => {
      throw issued;
    }).catch((e: unknown) => e)) as IsentError;
    expect(replayedFetchErr).not.toBe(issued);
    expect(replayedFetchErr).toMatchObject({
      name: "invalid_attachment",
      message: `Could not fetch the attachment ${clean}.`,
    });
    expect(collectCauses(replayedFetchErr)).not.toContain("SECRETSIG");

    // SDK-owned `attachmentFromUrl` and `encodeAttachment` redact signed URLs, final-segment bearer tokens, and content in debug output.
    const finalTokUrl = "https://user:pass@files.test/dl/tok_final_segment?X-Amz-Signature=SECRETSIG#frag";
    const ownedUrlAtt = attachmentFromUrl(finalTokUrl);
    expect(ownedUrlAtt.url).toBe(finalTokUrl);
    const denoSym = Symbol.for("Deno.customInspect");
    const denoInspect = (v: unknown) =>
      (v as Record<symbol, (ins: (x: unknown) => string, o: object) => string>)[denoSym]?.((x) => inspect(x), {}) ?? "";
    for (const dbg of [
      inspect(ownedUrlAtt),
      format("%o %s", ownedUrlAtt, ownedUrlAtt),
      String(ownedUrlAtt),
      JSON.stringify(ownedUrlAtt),
      denoInspect(ownedUrlAtt),
    ]) {
      expect(dbg).toContain("https://files.test");
      expect(dbg).not.toContain("tok_final_segment");
      expect(dbg).not.toContain("SECRETSIG");
      expect(dbg).not.toContain("user:pass");
      expect(dbg).not.toContain("#frag");
    }

    const encodedFinalTok = await encodeAttachment(
      ownedUrlAtt,
      async () => new Response("secret_pdf_bytes", { status: 200, headers: { "content-type": "application/pdf" } }),
    );
    expect(encodedFinalTok.filename).toBe("tok_final_segment");
    for (const dbg of [
      inspect(encodedFinalTok),
      format("%o %s", encodedFinalTok, encodedFinalTok),
      String(encodedFinalTok),
      denoInspect(encodedFinalTok),
    ]) {
      expect(dbg).toContain("[from-url]");
      expect(dbg).toContain("base64 chars>");
      expect(dbg).not.toContain("tok_final_segment");
      expect(dbg).not.toContain("SECRETSIG");
      expect(dbg).not.toContain("secret_pdf_bytes");
      expect(dbg).not.toContain(encodedFinalTok.content);
    }
    // Wire JSON serialization preserves the real wire fields.
    expect(JSON.parse(JSON.stringify(encodedFinalTok))).toMatchObject({
      filename: "tok_final_segment",
      contentType: "application/pdf",
    });
  });

  it("rejects a URL that fails", async () => {
    await expect(
      encodeAttachment({ url: "https://files.test/a.pdf" }, async () => new Response("", { status: 404 })),
    ).rejects.toMatchObject({
      name: "invalid_attachment",
      message: "Could not fetch the attachment https://files.test: HTTP 404.",
    });
    await expect(
      encodeAttachment({ url: "https://files.test/a.pdf" }, async () => {
        throw new TypeError("offline");
      }),
    ).rejects.toMatchObject({ name: "invalid_attachment", message: "Could not fetch the attachment https://files.test." });
  });
});

describe("emails.send with attachments", () => {
  it("encodes them before sending, fetching URLs with the client's fetch", async () => {
    const path = join(dir, "report.csv");
    writeFileSync(path, bytes);
    const { isent, calls } = client([
      (call: Call) =>
        call.url.host === "files.test" ? new Response(bytes, { headers: { "content-type": "image/png" } }) : json({ id: "em_1" }),
    ]);
    const { data, error } = await isent.emails.send({
      ...email,
      attachments: [
        { filename: "a.txt", content: bytes },
        { path },
        { url: "https://files.test/logo.png" },
        { filename: "b.txt", content: b64, contentType: "text/plain" },
      ],
    });
    expect(error).toBeNull();
    expect(data).toEqual({ id: "em_1" });
    const send = calls.find((c) => c.path === "/emails")!;
    expect((send.body as { attachments: unknown }).attachments).toEqual([
      { filename: "a.txt", content: b64 },
      { filename: "report.csv", content: b64 },
      { filename: "logo.png", content: b64, content_type: "image/png" },
      { filename: "b.txt", content: b64, content_type: "text/plain" },
    ]);
  });

  it("preserves bare content IDs for byte, file and URL sources and reads mixed-case metadata", async () => {
    const path = join(dir, "photo.png");
    writeFileSync(path, bytes);
    const { isent, calls } = client([
      new Response(bytes, { headers: { "content-type": "image/png" } }),
      json({ id: "em_1" }),
      json({ attachments: [{ filename: "logo.png", contentType: "image/png", content_id: "logo", size: 12 }] }),
    ]);
    await isent.emails.send({
      ...email,
      html: '<img src="cid:logo">',
      attachments: [
        { filename: "logo.png", content: b64, contentId: "logo" },
        { path, contentId: "photo" },
        attachmentFromUrl("https://files.test/banner.png", { contentId: "banner@example.com" }),
      ],
    });
    expect(calls[1]?.body).toMatchObject({
      attachments: [{ content_id: "logo" }, { content_id: "photo" }, { content_id: "banner@example.com", content_type: "image/png" }],
    });
    const { data } = await isent.emails.get("em_1");
    expect(data?.attachments[0]).toEqual({ filename: "logo.png", contentType: "image/png", contentId: "logo", size: 12 });
  });

  it("answers invalid_attachment without sending, or throws it with throwOnError", async () => {
    const a = client([json({ id: "em_1" })]);
    const { data, error, headers } = await a.isent.emails.send({ ...email, attachments: [{ path: join(dir, "missing.bin") }] });
    expect(data).toBeNull();
    expect(headers).toBeNull();
    expect(error?.name).toBe("invalid_attachment");
    expect(a.calls).toHaveLength(0);
    const b = client([json({ id: "em_1" })], { throwOnError: true });
    await expect(b.isent.emails.send({ ...email, attachments: [{ path: join(dir, "missing.bin") }] })).rejects.toMatchObject({
      name: "invalid_attachment",
    });
  });
});

describe("attachment downloads honour the request's signal and timeout", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A fetch for files.test that never answers until aborted; everything else gets `{ id }`. */
  function hangingDownloads() {
    const downloads: AbortSignal[] = [];
    const fetch = (input: string, init: RequestInit): Promise<Response> => {
      if (!input.startsWith("https://files.test/")) return Promise.resolve(json({ id: "em_1" }));
      downloads.push(init.signal as AbortSignal);
      return new Promise((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("This operation was aborted", "AbortError")));
      });
    };
    return { fetch, downloads };
  }

  const withUrl = { ...email, attachments: [{ url: "https://files.test/report.pdf" }] };

  it("times out a hung download with the client's timeout, as a timeout error, without sending", async () => {
    vi.useFakeTimers();
    const hang = hangingDownloads();
    const { isent, calls } = client([], { fetch: hang.fetch, timeout: 2_000 });
    const pending = isent.emails.send(withUrl);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(hang.downloads[0]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const { data, error } = await pending;
    expect(data).toBeNull();
    expect(error).toMatchObject({
      name: "timeout",
      statusCode: null,
      message: "Downloading the attachment https://files.test took over 2000 ms.",
    });
    expect(calls).toHaveLength(0);
  });

  it("uses the per-request timeout", async () => {
    vi.useFakeTimers();
    const hang = hangingDownloads();
    const { isent } = client([], { fetch: hang.fetch, timeout: 60_000 });
    const pending = isent.emails.send(withUrl, { timeout: 100 });
    await vi.advanceTimersByTimeAsync(100);
    expect((await pending).error?.name).toBe("timeout");
  });

  it("never starts a download when the signal is already aborted", async () => {
    const hang = hangingDownloads();
    const { isent } = client([], { fetch: hang.fetch });
    const { error } = await isent.emails.send(withUrl, { signal: AbortSignal.abort() });
    expect(error).toMatchObject({ name: "aborted", statusCode: null });
    expect(hang.downloads).toHaveLength(0);
    await expect(encodeAttachment({ url: "https://files.test/a.pdf" }, hang.fetch, { signal: AbortSignal.abort() })).rejects.toMatchObject({
      name: "aborted",
    });
    expect(hang.downloads).toHaveLength(0);
  });

  it("aborts a download in progress", async () => {
    vi.useFakeTimers();
    const hang = hangingDownloads();
    const { isent } = client([], { fetch: hang.fetch });
    const controller = new AbortController();
    const pending = isent.emails.send(withUrl, { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(10);
    expect(hang.downloads).toHaveLength(1);
    controller.abort();
    expect(hang.downloads[0]?.aborted).toBe(true);
    expect((await pending).error).toMatchObject({ name: "aborted", statusCode: null });
  });

  it("throws the abort with throwOnError, and clears its timer after a download", async () => {
    vi.useFakeTimers();
    const { isent } = client([], { fetch: hangingDownloads().fetch, throwOnError: true });
    await expect(isent.emails.send(withUrl, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: "aborted" });
    const ok = async () => new Response(bytes);
    await encodeAttachment({ url: "https://files.test/x.bin" }, ok, { timeout: 5 });
    expect(vi.getTimerCount()).toBe(0);
  });
});
