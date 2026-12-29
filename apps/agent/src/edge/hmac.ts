import { hex } from "./telegram-login.ts";

const encoder = new TextEncoder();

const hmacOf = async (key: BufferSource | string, text: string) =>
  await crypto.subtle.sign(
    "HMAC",
    await crypto.subtle.importKey(
      "raw",
      typeof key === "string" ? encoder.encode(key) : key,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    ),
    encoder.encode(text)
  );

export const signatureWithBotToken = async (
  keyWord: string,
  botToken: string,
  text: string
) => hex(await hmacOf(await hmacOf(keyWord, botToken), text));
