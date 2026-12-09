import { Effect, Schema } from "effect";

import { readFileToolName } from "../file/file-tool-names.ts";
import type { Files } from "../file/files.ts";
import type { TrustLevel } from "../notes/note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { Redactor } from "../tracing/redactor.ts";

export const saveJobFileToolName = "save_job_file";

export interface SaveJobFileServices {
  readonly files: Files["Service"];
  readonly jobId: string;
  readonly trustLevel: () => TrustLevel;
  readonly maxCharacters: number;
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

const maxNameCharacters = 120;

const SaveJobFileInputOf = (maxCharacters: number) =>
  Schema.Struct({
    name: Schema.String.pipe(
      Schema.check(
        Schema.isPattern(/\S/u),
        Schema.isMaxLength(maxNameCharacters)
      ),
      Schema.annotate({
        description: "A short name that says what the text is.",
      })
    ),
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
      name: saveJobFileToolName,
      description: `Keep a long text of this job as a File, for example notes on a part of a document. Put only its File id in the notepad. A later step reads it with ${readFileToolName}. The Owner does not get this File.`,
      inputSchema: SaveJobFileInputOf(services.maxCharacters),
      callClass: "Read",
      failureMessage:
        "The text was not kept. Keep the important part in the notepad.",
      work: ({ name, text }, { toolCallId }) =>
        services.files
          .keepJobText({
            jobId: services.jobId,
            sourceEventId: jobFileSourceEventIdOf(eventId, toolCallId),
            name,
            text,
            trustLevel: services.trustLevel(),
          })
          .pipe(
            Effect.orDie,
            Effect.map((file) => ({ fileId: file.fileId, name: file.name }))
          ),
    }
  );
