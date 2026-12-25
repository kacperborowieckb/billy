import { Effect, Option, Schema } from "effect";

import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { filePartsOf } from "./file-parts.ts";
import { markUntrustedFileText } from "./file-text.ts";
import { findFilesToolName, readFileToolName } from "./file-tool-names.ts";
import type { FileToolServices } from "./file-tool-services.ts";
import type { StoredFile } from "./files.ts";
import { foundFile } from "./found-file.ts";
import { webJobText } from "./web-job-text.ts";
import type { WebJob } from "./web-job-text.ts";

export const fileNotReadMessage =
  "The File could not be read. Tell the Owner that you could not look in their file.";

export const unknownFileMessage = `There is no File with this id. Use an id that ${findFilesToolName} returned.`;

const ReadFileInput = Schema.Struct({
  fileId: Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u)),
    Schema.annotate({
      description: `The File id, from the message that brought the File or from ${findFilesToolName}.`,
    })
  ),
  part: Schema.optionalKey(
    Schema.Int.pipe(
      Schema.check(Schema.isGreaterThanOrEqualTo(1)),
      Schema.annotate({
        description:
          "Which part of a long text to read, from 1. Leave it out for the first call.",
      })
    )
  ),
});

export interface ReadFileServices extends FileToolServices {
  readonly backgroundJobs: Pick<BackgroundJobs["Service"], "webJobOf">;
}

const textOfPart = (
  { trustLevel }: StoredFile,
  text: string,
  webJob: Option.Option<WebJob>
) => {
  if (trustLevel !== "untrusted") {
    return text;
  }
  return Option.isSome(webJob)
    ? markUntrustedContent(text)
    : markUntrustedFileText(text);
};

export const readFileTool = (
  {
    files,
    ownerTimeZone,
    progress,
    redactor,
    backgroundJobs,
  }: ReadFileServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: readFileToolName,
      ability: {
        group: "Files",
        hint: "Read the text that code read from a File.",
      },
      description: `Read the text that code read from one File of the Owner at intake. A short text comes at once. For a long text, the first call returns the number of parts and no text, and each later call returns the part that you ask for: read the parts that you need. A File with no text says why in extractState. Never add numbers from Files yourself.`,
      inputSchema: ReadFileInput,
      callClass: "Read",
      failureMessage: fileNotReadMessage,
      work: ({ fileId, part }) =>
        Effect.gen(function* readFileWork() {
          const stored = yield* files.byId(fileId);
          if (Option.isNone(stored)) {
            return yield* new ToolFailed({ message: unknownFileMessage });
          }
          const file = stored.value;
          const facts = foundFile(file, yield* ownerTimeZone);
          const parts = filePartsOf(file.extract ?? "");
          const wanted = part ?? (parts.length === 1 ? 1 : undefined);
          if (parts.length === 0 || wanted === undefined) {
            return facts;
          }
          const text = parts[wanted - 1];
          if (text === undefined) {
            return yield* new ToolFailed({
              message: `This File has parts 1 to ${parts.length}.`,
            });
          }
          yield* files.recordTextRead(file.fileId, eventId);
          const webJob =
            file.jobId === null
              ? Option.none<WebJob>()
              : yield* backgroundJobs.webJobOf(file.jobId);
          return {
            ...facts,
            ...(Option.isSome(webJob)
              ? { webJob: webJobText(webJob.value, file.trustLevel) }
              : {}),
            part: wanted,
            text: textOfPart(file, text, webJob),
          };
        }),
    }
  );
