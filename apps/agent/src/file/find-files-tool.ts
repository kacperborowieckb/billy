import { Effect, Schema } from "effect";

import { runScriptToolName } from "../code-mode/script-api.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { findFilesToolName, readFileToolName } from "./file-tool-names.ts";
import type { FileToolServices } from "./file-tool-services.ts";
import { fileKinds } from "./file.ts";
import { foundFile } from "./found-file.ts";
import { LocalDaySchema, sentPeriodOf } from "./sent-period.ts";

export const filesNotFoundMessage =
  "The Files could not be searched. Tell the Owner that you could not look in their files.";

export const defaultFileSearchLimit = 5;
export const maxFileSearchLimit = 20;

const FindFilesInput = Schema.Struct({
  query: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description:
          "Keywords from the name or the text of the File. Leave it out to list the newest Files.",
      })
    )
  ),
  kind: Schema.optionalKey(Schema.Literals(fileKinds)),
  sentFrom: Schema.optionalKey(
    LocalDaySchema.pipe(
      Schema.annotate({
        description:
          "The first day that the File can be from, as YYYY-MM-DD in the time zone of the Owner.",
      })
    )
  ),
  sentTo: Schema.optionalKey(
    LocalDaySchema.pipe(
      Schema.annotate({
        description:
          "The last day that the File can be from, as YYYY-MM-DD in the time zone of the Owner.",
      })
    )
  ),
  limit: Schema.optionalKey(
    Schema.Int.pipe(
      Schema.check(
        Schema.isBetween({ minimum: 1, maximum: maxFileSearchLimit })
      ),
      Schema.annotate({
        description: `How many Files to return at most. The default is ${defaultFileSearchLimit}.`,
      })
    )
  ),
});

export const findFilesTool = (
  { files, ownerTimeZone, progress, redactor }: FileToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: findFilesToolName,
      ability: {
        group: "Files",
        hint: "Find a photo, PDF, or voice message that the Owner sent, also days later: by words in its name or text, by kind, or by day.",
      },
      description: `Find the photos, PDFs, and voice messages that the Owner sent, by words in their name or text, by kind, and by day. Returns the Files with every word first, and then Files with only some of them, which can be about another topic, or the newest first with no query. Each File comes with its File id, the number of parts of its text, and the page count of a PDF, and no text. Read the text with ${readFileToolName}. An empty list means that no File matches. Use ${runScriptToolName} with fileExtracts, when you have it, to add or compare numbers from Files. Also use it to make a change for each File.`,
      inputSchema: FindFilesInput,
      callClass: "Read",
      failureMessage: filesNotFoundMessage,
      work: ({ query, kind, sentFrom, sentTo, limit }) =>
        Effect.gen(function* findFilesWork() {
          const timeZone = yield* ownerTimeZone;
          const found = yield* files.find({
            query,
            kind,
            ...(yield* sentPeriodOf({ sentFrom, sentTo }, timeZone)),
            limit: limit ?? defaultFileSearchLimit,
          });
          return { files: found.map((file) => foundFile(file, timeZone)) };
        }),
    }
  );
