import { Effect, Option, Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { Usage } from "../model-gateway/usage-ledger.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { FileExtractor } from "./file-extractor.ts";
import { maxPdfPages } from "./file-limits.ts";
import { markUntrustedFileText } from "./file-text.ts";
import { findFilesToolName } from "./file-tool-names.ts";
import type { Files, StoredFile } from "./files.ts";
import { pdfPagesOf } from "./pdf-pages.ts";
import type { PageRange } from "./pdf-pages.ts";
import { readFilePagesToolName } from "./read-file-pages-tool-name.ts";
import { unknownFileMessage } from "./read-file-tool.ts";

export { readFilePagesToolName };

export interface ReadFilePagesServices {
  readonly files: Files["Service"];
  readonly extractor: FileExtractor["Service"];
  readonly reachedCostLimit: Effect.Effect<boolean>;
  readonly recordExtractUsage: (
    eventId: string,
    modelId: string,
    usage: Usage
  ) => Effect.Effect<void>;
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

const pageNumber = (description: string) =>
  Schema.Int.pipe(
    Schema.check(Schema.isGreaterThanOrEqualTo(1)),
    Schema.annotate({ description })
  );

const ReadFilePagesInput = Schema.Struct({
  fileId: Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u)),
    Schema.annotate({
      description: `The id of a PDF File, from the goal or from ${findFilesToolName}.`,
    })
  ),
  firstPage: pageNumber("The first page to read, from 1."),
  lastPage: pageNumber(
    `The last page to read. At most ${maxPdfPages} pages in one call.`
  ),
});

type ReadFilePagesCall = typeof ReadFilePagesInput.Type;

export const notPdfMessage =
  "This File is not a PDF with a known page count, so it has no pages to read. Use read_file.";

export const costLimitMessage =
  "The Owner's cost limit is reached, so code read no pages. Finish with what you have.";

export const outputLimitMessage = `The text of these pages was too long to read in one call. Read fewer pages.`;

export const pagesNotReadMessage =
  "The pages could not be read. Say in the result that this part of the File was not read.";

const refusal = (message: string) => new ToolFailed({ message });

const rangeRefusal = (
  { firstPage, lastPage }: PageRange,
  pageCount: number
): string | undefined => {
  if (firstPage > lastPage) {
    return "firstPage must not be after lastPage.";
  }
  if (lastPage > pageCount) {
    return `This PDF has pages 1 to ${pageCount}.`;
  }
  return lastPage - firstPage + 1 > maxPdfPages
    ? `Read at most ${maxPdfPages} pages in one call.`
    : undefined;
};

const pdfOrFail = Effect.fnUntraced(function* pdfOrFail(
  files: Files["Service"],
  { fileId, firstPage, lastPage }: ReadFilePagesCall
) {
  const stored = yield* files.byId(fileId);
  if (Option.isNone(stored)) {
    return yield* refusal(unknownFileMessage);
  }
  const file = stored.value;
  if (file.kind !== "pdf" || file.pageCount === null) {
    return yield* refusal(notPdfMessage);
  }
  const rangeMessage = rangeRefusal({ firstPage, lastPage }, file.pageCount);
  if (rangeMessage !== undefined) {
    return yield* refusal(rangeMessage);
  }
  return { ...file, pageCount: file.pageCount };
});

const textOfPages = (file: StoredFile, text: string) =>
  file.trustLevel === "untrusted" ? markUntrustedFileText(text) : text;

export const readFilePagesTool = (
  services: ReadFilePagesServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: readFilePagesToolName,
      description: `Read the text of a range of pages of a PDF File, also of a PDF that is too long to read at once. Each call reads at most ${maxPdfPages} pages and costs a model call, so read each range once and keep what you need.`,
      inputSchema: ReadFilePagesInput,
      callClass: "Read",
      runsOutsideTransaction: true,
      failureMessage: pagesNotReadMessage,
      work: (call) =>
        Effect.gen(function* readFilePagesWork() {
          const { files, extractor } = services;
          const file = yield* pdfOrFail(files, call);
          if (yield* services.reachedCostLimit) {
            return yield* refusal(costLimitMessage);
          }
          const bytes = yield* files
            .bytesOf(file.fileId, file.version)
            .pipe(Effect.orDie);
          if (Option.isNone(bytes)) {
            return yield* refusal(pagesNotReadMessage);
          }
          const pages = yield* pdfPagesOf(bytes.value, call).pipe(
            Effect.mapError(() => refusal(pagesNotReadMessage))
          );
          const extraction = yield* extractor
            .extract({
              eventId,
              kind: "pdf",
              bytes: pages,
              mediaType: file.mediaType,
              durationSeconds: null,
            })
            .pipe(
              Effect.tapError(({ modelId, usage }) =>
                services.recordExtractUsage(eventId, modelId, usage)
              ),
              Effect.mapError(() => refusal(pagesNotReadMessage))
            );
          yield* services.recordExtractUsage(
            eventId,
            extraction.modelId,
            extraction.usage
          );
          if (extraction.reachedOutputLimit) {
            return yield* refusal(outputLimitMessage);
          }
          yield* files.recordTextRead(file.fileId, eventId).pipe(Effect.orDie);
          return {
            fileId: file.fileId,
            name: file.name,
            pageCount: file.pageCount,
            firstPage: call.firstPage,
            lastPage: call.lastPage,
            text: textOfPages(file, extraction.text),
          };
        }),
    }
  );
