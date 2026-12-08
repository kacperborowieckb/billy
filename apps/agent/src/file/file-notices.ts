import type { ExtractState } from "./file.ts";
import type { FileRefusal, MessageFile } from "./message-file.ts";

const unreadNotices: Readonly<Record<Exclude<ExtractState, "done">, string>> = {
  pending:
    "I kept your recording, but I did not read it. Send it again after the reset.",
  too_large: "I kept your recording, but I cannot read a file that long yet.",
  failed: "I kept your recording, but I could not read it.",
};

const refusalNotices: Readonly<Record<FileRefusal, string>> = {
  too_large_to_take:
    "That file is too large for me to take, so I did not keep it.",
  not_downloaded:
    "I could not get your file from the chat, so I did not keep it. Send it again.",
};

export interface FileMessage {
  readonly file?: MessageFile | undefined;
  readonly fileRefusal?: FileRefusal | undefined;
}

const noticeOf = ({ file, fileRefusal }: FileMessage) => {
  if (fileRefusal !== undefined) {
    return refusalNotices[fileRefusal];
  }
  return file === undefined || file.extractState === "done"
    ? undefined
    : unreadNotices[file.extractState];
};

export const fileNoticesOf = (
  messages: readonly FileMessage[]
): readonly string[] => [
  ...new Set(
    messages.flatMap((message) => {
      const notice = noticeOf(message);
      return notice === undefined ? [] : [notice];
    })
  ),
];

export const withFileNotices = (text: string, notices: readonly string[]) =>
  [text, ...notices].filter((part) => part.trim().length > 0).join("\n\n");
