import { writeFileSync } from "node:fs";
import nodePath from "node:path";

import {
  pageCopyForms,
  SharePageAnswerSchema,
  sharePagePath,
} from "@repo/contracts/billy-page";
import type { LastPageValues } from "@repo/contracts/billy-page";
import { Effect } from "effect";

import { callerFolderOf, decodedAs } from "./page-ask.ts";
import type { askedWith } from "./page-ask.ts";

interface CopyFile {
  readonly fileName: string;
  readonly bytes: Uint8Array;
}

interface ShareOptions {
  readonly ask: ReturnType<typeof askedWith>;
  readonly shown: LastPageValues;
  readonly documentsInChat: () => readonly CopyFile[];
  readonly out: string | undefined;
}

const csvLinesShown = 12;

const contentLines = ({ fileName, bytes }: CopyFile) =>
  fileName.endsWith(".csv")
    ? new TextDecoder()
        .decode(bytes)
        .split("\r\n")
        .slice(0, csvLinesShown)
        .map((line) => `  ${line}`)
    : [];

const fileLines = (
  where: string,
  file: CopyFile,
  out: string | undefined
): readonly string[] => {
  if (out !== undefined) {
    writeFileSync(
      nodePath.join(callerFolderOf(out), file.fileName),
      file.bytes
    );
  }
  return [
    `Copy ${where}: "${file.fileName}", ${file.bytes.byteLength} bytes`,
    ...contentLines(file),
  ];
};

export const shareLines = ({
  ask,
  shown,
  documentsInChat,
  out,
}: ShareOptions) =>
  Effect.forEach(
    pageCopyForms,
    Effect.fnUntraced(function* shareLinesOfForm(form) {
      const before = documentsInChat().length;
      const answer = yield* ask(sharePagePath, {
        pageId: shown.pageId,
        version: shown.version,
        form,
        shown: Object.fromEntries(
          Object.entries(shown.drawing.sources).map(
            ([name, { readAt, problem }]) => [name, { readAt, problem }]
          )
        ),
      }).pipe(Effect.flatMap(decodedAs(sharePagePath, SharePageAnswerSchema)));
      const inChat = documentsInChat().slice(before);
      return [
        `Share as ${form}: ${answer._tag}${answer._tag === "NotCopied" ? `, ${answer.reason}` : ""}`,
        ...(answer._tag === "Copied"
          ? fileLines(
              "for the share sheet",
              {
                fileName: answer.filename,
                bytes: Buffer.from(answer.base64, "base64"),
              },
              out
            )
          : []),
        ...inChat.flatMap((file) => fileLines("in the chat", file, out)),
      ];
    })
  ).pipe(Effect.map((lines) => lines.flat()));
