import { Effect, Option, Schema } from "effect";
import type { DateTime } from "effect";

import {
  noDecidingValues,
  targetArguments,
} from "../approval/deciding-values.ts";
import { namesSeveral } from "../approval/distinct-ids.ts";
import { ownWordsOf } from "../background-job/job-start.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import { spokenChange, spokenNameOf } from "../receipt/spoken-change.ts";
import { sameTarget, targetTitle } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import { textFoundInWords } from "../routine/owner-words.ts";
import { workLogOpField } from "./work-log-input-fields.ts";
import { OlderThan, outputOfPage } from "./work-log-output.ts";
import { workLogRecordsOf } from "./work-log-records.ts";
import type { WorkLogChange } from "./work-log-row-state.ts";
import { workLogToolName } from "./work-log-tool-names.ts";
import { maxEntryTextCharacters } from "./work-log-values.ts";
import type { WorkLog } from "./work-log.ts";

export const workLogNotChangedMessage =
  "The Work Log could not be read or changed. Tell the Owner that nothing changed.";

export const unknownEntryMessage =
  "The Work Log has no entry with one of these ids. List the entries first, and use an id from the list. Nothing changed.";

export const correctionNeedsOwnerWordsMessage =
  "Code keeps a correction only in the words that the Owner typed in this message. The text of this call is not in them. Call it again with exactly their words, or ask the Owner what is right. Nothing changed.";

const EntryId = Schema.String.pipe(
  Schema.annotate({ description: "The id of an entry, from op list." })
);

const ListWorkLogInput = Schema.Struct({
  op: workLogOpField("list"),
  subjectId: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description:
          "The id of the Schedule, the watch, or the Goal Plan. Leave it out for the newest entries of all repeated work.",
      })
    )
  ),
  olderThan: Schema.optionalKey(OlderThan),
});

const CorrectWorkLogInput = Schema.Struct({
  op: workLogOpField("correct"),
  entryId: EntryId,
  text: Schema.Trim.pipe(
    Schema.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(maxEntryTextCharacters)
    ),
    Schema.annotate({
      description: `The right text, exactly in the words of the Owner from this message. At most ${maxEntryTextCharacters} characters.`,
    })
  ),
});

const DeleteFromWorkLogInput = Schema.Struct({
  op: workLogOpField("delete"),
  entryIds: Schema.NonEmptyArray(EntryId),
});

export interface WorkLogReadServices extends RecordedToolServices {
  readonly workLog: WorkLog["Service"];
  readonly behavior: BehaviorConfig;
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone>>;
}

export interface WorkLogChangeServices extends RecordedToolServices {
  readonly workLog: WorkLog["Service"];
  readonly undos: ChangeUndos["Service"];
}

const entriesText = (entryIds: readonly string[]) =>
  entryIds.length === 1 ? "an entry" : `${entryIds.length} entries`;

const isInOwnWords = (burst: Option.Option<Burst>, text: string) =>
  Option.exists(Option.flatMap(burst, ownWordsOf), (words) =>
    textFoundInWords(text, words)
  );

const ensureEntries = Effect.fnUntraced(
  function* ensureEntries(
    workLog: WorkLog["Service"],
    entryIds: readonly string[]
  ) {
    const found = yield* workLog.byIds(entryIds);
    if (found.length !== new Set(entryIds).size) {
      return yield* new ToolFailed({ message: unknownEntryMessage });
    }
  },
  Effect.mapError((failure) =>
    failure instanceof ToolFailed
      ? failure
      : new ToolFailed({ message: workLogNotChangedMessage })
  )
);

const recordUndo = (
  { undos, eventId }: WorkLogChangeServices,
  toolCallId: string,
  change: WorkLogChange
) =>
  undos
    .record({
      eventId,
      toolCallId,
      inverse: { _tag: "RestoreWorkLogEntries", ...change },
    })
    .pipe(Effect.orDie);

export const listWorkLogTool = ({
  workLog,
  behavior,
  ownerTimeZone,
  eventId,
  progress,
  redactor,
}: WorkLogReadServices) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: workLogToolName,
      description:
        "{subjectId?, olderThan?}: the newest entries, when the Owner asks what repeated work found or did.",
      inputSchema: ListWorkLogInput,
      callClass: "Read",
      failureMessage: workLogNotChangedMessage,
      work: Effect.fnUntraced(function* work({ subjectId, olderThan }) {
        return outputOfPage(
          yield* workLog.pageForOwner(
            { subjectId, olderThan },
            { behavior, timeZone: yield* ownerTimeZone }
          )
        );
      }),
    }
  );

export const correctWorkLogTool = (
  services: WorkLogChangeServices,
  burst: Option.Option<Burst>
) => {
  const { workLog, eventId, progress, redactor } = services;
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: workLogToolName,
      description:
        "{entryId, text}: correct an entry that the Owner says is wrong.",
      inputSchema: CorrectWorkLogInput,
      callClass: "Undoable",
      decidingValues: noDecidingValues,
      change: changing("change to a Work Log"),
      undoable: () => true,
      resolve: Effect.fnUntraced(function* resolve(call) {
        if (!isInOwnWords(burst, call.text)) {
          return yield* new ToolFailed({
            message: correctionNeedsOwnerWordsMessage,
          });
        }
        yield* ensureEntries(workLog, [call.entryId]);
        return call;
      }),
      targetLabel: ({ text }) =>
        sameTarget(
          `correction of a Work Log entry to ${targetTitle(text)}`,
          spokenChange("change", `my work notes to ${targetTitle(text)}`, [
            spokenNameOf(text),
          ])
        ),
      approvalSummary: ({ text }) =>
        `Correct an entry of the Work Log to: ${text}`,
      failureMessage: workLogNotChangedMessage,
      work: Effect.fnUntraced(function* work(
        { entryId, text },
        { toolCallId }
      ) {
        yield* recordUndo(
          services,
          toolCallId,
          yield* workLog.correct(entryId, text)
        );
        return { corrected: entryId };
      }),
    }
  );
};

export const deleteFromWorkLogTool = (services: WorkLogChangeServices) => {
  const { workLog, eventId, progress, redactor } = services;
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: workLogToolName,
      description: "{entryIds}: delete entries that the Owner wants gone.",
      inputSchema: DeleteFromWorkLogInput,
      callClass: "Undoable",
      decidingValues: ({ entryIds }) =>
        workLogRecordsOf(workLog).pipe(
          Effect.map((records) =>
            targetArguments("entryIds", entryIds, records)
          )
        ),
      change: changing("change to a Work Log"),
      undoable: () => true,
      changesSeveralRecords: ({ entryIds }) =>
        namesSeveral(undefined, entryIds),
      resolve: (call) =>
        ensureEntries(workLog, call.entryIds).pipe(Effect.as(call)),
      targetLabel: ({ entryIds }) =>
        sameTarget(
          `deletion of ${entriesText(entryIds)} of the Work Log`,
          spokenChange("delete", `${entriesText(entryIds)} of my work notes`)
        ),
      approvalSummary: ({ entryIds }) =>
        `Delete ${entriesText(entryIds)} of the Work Log`,
      failureMessage: workLogNotChangedMessage,
      work: Effect.fnUntraced(function* work({ entryIds }, { toolCallId }) {
        yield* recordUndo(
          services,
          toolCallId,
          yield* workLog.remove(entryIds)
        );
        return { deleted: entryIds };
      }),
    }
  );
};
