import { readFile } from "node:fs/promises";
import nodePath from "node:path";

import { Effect } from "effect";

import type { FakeFileReads } from "./local-fakes.ts";
import type { NumberedMessage } from "./message-groups.ts";

export const attachPrefix = "attach: ";

const captionSeparator = "|";

const isAttachMessage = (text: string) => text.startsWith(attachPrefix);

const documentOf = (mimeType: string) => (fileId: string, size: number) => ({
  document: { file_id: fileId, mime_type: mimeType, file_size: size },
});

const recordingSeconds = 5;

const messageFieldsByExtension: Readonly<
  Record<string, (fileId: string, size: number) => object>
> = {
  ".pdf": documentOf("application/pdf"),
  ".jpg": (fileId, size) => ({
    photo: [{ file_id: fileId, width: 800, height: 600, file_size: size }],
  }),
  ".ogg": (fileId, size) => ({
    voice: {
      file_id: fileId,
      duration: recordingSeconds,
      mime_type: "audio/ogg",
      file_size: size,
    },
  }),
  ".mp3": (fileId, size) => ({
    audio: {
      file_id: fileId,
      duration: recordingSeconds,
      mime_type: "audio/mpeg",
      file_size: size,
    },
  }),
};

const attachedFileOf = Effect.fnUntraced(function* attachedFileOf(
  text: string,
  fileId: string
) {
  const [path = "", ...caption] = text
    .slice(attachPrefix.length)
    .split(captionSeparator);
  const bytes = yield* Effect.promise(() => readFile(path));
  const messageFields =
    messageFieldsByExtension[nodePath.extname(path).toLowerCase()] ??
    documentOf("application/octet-stream");
  return {
    bytes,
    fields: {
      ...messageFields(fileId, bytes.byteLength),
      ...(caption.length === 0
        ? {}
        : { caption: caption.join(captionSeparator) }),
    },
  };
});

export const fileFieldsOf = Effect.fnUntraced(function* fileFieldsOf(
  { text, messageId }: Pick<NumberedMessage, "text" | "messageId">,
  keepTelegramFile: (fileId: string, bytes: Buffer) => void
) {
  if (!isAttachMessage(text)) {
    return;
  }
  const fileId = `local-file-${messageId}`;
  const { bytes, fields } = yield* attachedFileOf(text, fileId);
  keepTelegramFile(fileId, bytes);
  return fields;
});

export const fileReadLines = (
  messages: readonly string[],
  fileReads: () => FakeFileReads
) => {
  if (!messages.some(isAttachMessage)) {
    return [];
  }
  const { extractions, transcriptions } = fileReads();
  return [
    `File reads so far: ${extractions} extraction calls to the fake model, ${transcriptions} transcriptions by the fake Workers AI`,
  ];
};
