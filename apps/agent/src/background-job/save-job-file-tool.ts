import { Effect, Schema } from "effect";

import { filesToolName } from "../file/file-tool-names.ts";
import { fileOpField } from "../file/files-input-fields.ts";
import type { Files } from "../file/files.ts";
import type { TrustLevel } from "../notes/note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { Redactor } from "../tracing/redactor.ts";

export interface SaveJobFileServices {
  readonly files: Files["Service"];
  readonly jobId: string;
  readonly trustLevel: () => TrustLevel;
  readonly maxCharacters: number;
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

export const jobFileName = "Notes of a Background Job";

const SaveJobFileInputOf = (maxCharacters: number) =>
  Schema.Struct({
    op: fileOpField("save"),
    text: Schema.String.pipe(
      Schema.check(Schema.isMinLength(1), Schema.isMaxLength(maxCharacters)),
      Schema.annotate({
        description: `The text to keep. At most ${maxCharacters} characters.`,
      })
    ),
  });

export const jobFileSourceEventIdOf = (eventId: string, toolCallId: string) =>
  `${eventId}:file:${toolCallId}`;

export const saveJobFileTool = (
  services: SaveJobFileServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: filesToolName,
      description:
        "{text}: keep a long text of this job as a File for a later step. Put only its File id in the notepad. The Owner does not get this File.",
      inputSchema: SaveJobFileInputOf(services.maxCharacters),
      callClass: "Read",
      failureMessage:
        "The text was not kept. Keep the important part in the notepad.",
      work: ({ text }, { toolCallId }) =>
        services.files
          .keepJobText({
            jobId: services.jobId,
            sourceEventId: jobFileSourceEventIdOf(eventId, toolCallId),
            name: jobFileName,
            text,
            trustLevel: services.trustLevel(),
          })
          .pipe(
            Effect.orDie,
            Effect.map((file) => ({ fileId: file.fileId, name: file.name }))
          ),
    }
  );
