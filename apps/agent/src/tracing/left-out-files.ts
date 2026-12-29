import type { ModelMessage, UserModelMessage } from "ai";
import { Effect } from "effect";

import { sha256HexOfBytes } from "../sha256-hex.ts";

type UserPart = Exclude<UserModelMessage["content"], string>[number];

const markOpening = "[File left out of the Trace: ";

export const leftOutFileMarkOf = Effect.fnUntraced(function* leftOutFileMarkOf(
  mediaType: string,
  bytes: Uint8Array
) {
  const hash = yield* sha256HexOfBytes(bytes);
  return `${markOpening}${mediaType}, ${bytes.byteLength} bytes, SHA-256 ${hash}]`;
});

export const holdsLeftOutFile = (messages: readonly ModelMessage[]) =>
  JSON.stringify(messages).includes(markOpening);

const partWithoutFile = Effect.fnUntraced(function* partWithoutFile(
  part: UserPart
) {
  if (part.type === "file" && part.data instanceof Uint8Array) {
    return {
      type: "text",
      text: yield* leftOutFileMarkOf(part.mediaType, part.data),
    } satisfies UserPart;
  }
  return part;
});

export const withFilesLeftOut = (messages: readonly ModelMessage[]) =>
  Effect.forEach(messages, (message) =>
    message.role === "user" && typeof message.content !== "string"
      ? Effect.forEach(message.content, partWithoutFile).pipe(
          Effect.map((content): ModelMessage => ({ ...message, content }))
        )
      : Effect.succeed(message)
  );
