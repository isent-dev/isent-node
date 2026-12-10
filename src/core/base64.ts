import type { AttachmentContent } from "../types/emails";

// Base64 of bytes, on every runtime (btoa is global on Node 16+, Bun, Deno, Workers and browsers).
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk) as unknown as number[]);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Attachment content as base64: a string is taken to be base64 already; Uint8Array (Node Buffers too), ArrayBuffer and
 * Blob (File) are encoded.
 */
export async function toBase64(content: AttachmentContent): Promise<string> {
  if (typeof content === "string") return content;
  if (content instanceof Uint8Array) return bytesToBase64(content);
  if (content instanceof ArrayBuffer) return bytesToBase64(new Uint8Array(content));
  if (typeof Blob !== "undefined" && content instanceof Blob) return bytesToBase64(new Uint8Array(await content.arrayBuffer()));
  if (ArrayBuffer.isView(content)) {
    const view = content as ArrayBufferView;
    return bytesToBase64(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  }
  throw new TypeError("Attachment content must be a base64 string, Uint8Array, ArrayBuffer or Blob.");
}
