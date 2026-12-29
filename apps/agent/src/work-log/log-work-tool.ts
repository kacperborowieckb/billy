import { Effect, Option, Schema } from "effect";

import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import { jobTrustOf } from "../background-job/job-trust.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { mergedRecordIds } from "./records-read.ts";
import type { WorkLogRun } from "./work-log-entries.ts";
import { workLogOpField } from "./work-log-input-fields.ts";
import { workLogToolName } from "./work-log-tool-names.ts";
import {
  maxEntryTextCharacters,
  maxFindingKeyCharacters,
  workLogEntryKinds,
} from "./work-log-values.ts";
import type { WorkLog } from "./work-log.ts";

export const workNotLoggedMessage =
  "The entries were not kept in the Work Log. Go on with the work. Do not say that you recorded them.";

const shortText = (maxCharacters: number, description: string) =>
  Schema.Trim.pipe(
    Schema.check(Schema.isMinLength(1), Schema.isMaxLength(maxCharacters)),
    Schema.annotate({
      description: `${description} At most ${maxCharacters} characters.`,
    })
  );

const LogWorkInput = Schema.Struct({
  op: workLogOpField("add"),
  entries: Schema.NonEmptyArray(
    Schema.Struct({
      kind: Schema.Literals(workLogEntryKinds).pipe(
        Schema.annotate({
          description:
            "done: work that this run did. found: a thing that this run found. failed: what did not work. next: what the next run must do or know.",
        })
      ),
      text: shortText(maxEntryTextCharacters, "One short plain sentence."),
      findingKey: Schema.optionalKey(
        shortText(
          maxFindingKeyCharacters,
          "For found only: a stable name of the thing, such as its URL or its id. It stays the same when a price or a text of the thing changes. Code compares it with the earlier runs."
        )
      ),
    })
  ),
});

export interface LogWorkServices extends RecordedToolServices {
  readonly workLog: WorkLog["Service"];
  readonly backgroundJobs: Pick<BackgroundJobs["Service"], "byId">;
}

export const logWorkTool = (
  { workLog, backgroundJobs, eventId, progress, redactor }: LogWorkServices,
  run: WorkLogRun
) => {
  const readByJob = Effect.gen(function* readByJobEffect() {
    const job =
      run.jobId === undefined
        ? Option.none()
        : yield* backgroundJobs.byId(run.jobId);
    return Option.match(job, {
      onNone: () => [],
      onSome: ({ recordIds }) => recordIds,
    });
  });
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: workLogToolName,
      description:
        "{entries}: record what this run did, found, could not do, and what the next run must know. The result says for each finding with a findingKey if it is new or was seen before. Do it before you write to the Owner.",
      inputSchema: LogWorkInput,
      callClass: "Read",
      failureMessage: workNotLoggedMessage,
      work: Effect.fnUntraced(function* work({ entries }, { turnTrust }) {
        if (turnTrust === undefined) {
          return yield* new ToolFailed({ message: workNotLoggedMessage });
        }
        const writer = {
          run,
          eventId,
          trust: jobTrustOf(turnTrust),
          recordIds: mergedRecordIds(
            yield* workLog.recordIdsReadIn(eventId),
            yield* readByJob
          ),
        };
        return {
          logged: yield* Effect.forEach(entries, (entry) =>
            workLog.add(writer, {
              kind: entry.kind,
              text: redactor.redact(entry.text),
              ...(entry.findingKey === undefined
                ? {}
                : { findingKey: redactor.redact(entry.findingKey) }),
            })
          ),
        };
      }),
    }
  );
};
