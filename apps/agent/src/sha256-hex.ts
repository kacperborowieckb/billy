import { Effect } from "effect";

export const sha256HexOfBytes = (bytes: Uint8Array) =>
  Effect.promise(async () => {
    const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
    return Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0")
    ).join("");
  });

export const sha256Hex = (text: string) =>
  sha256HexOfBytes(new TextEncoder().encode(text));
