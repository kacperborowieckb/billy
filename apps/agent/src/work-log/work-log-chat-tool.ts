import type { JSONValue } from "ai";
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
import type {
  RecordedToolServices,
  WorkCall,
} from "../personal-agent/recorded-tool.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import { spokenChange, spokenNameOf } from "../receipt/spoken-change.ts";
import { sameTarget, targetTitle } from "../receipt/target-label.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import { changing, changingNothing } from "../receipt/tool-change.ts";
import { textFoundInWords } from "../routine/owner-words.ts";
import { OlderThan, outputOfPage } from "./work-log-output.ts";
import { workLogRecordsOf } from "./work-log-records.ts";
import type { WorkLogChange } from "./work-log-row-state.ts";
import { maxEntryTextCharacters, workLogToolName } from "./work-log-values.ts";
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

const listFields = {
  subjectId: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description:
          "For list: the id of the Schedule, the watch, or the Goal Plan. Leave it out for the newest entries of all repeated work.",
      })
    )
  ),
  olderThan: Schema.optionalKey(OlderThan),
};

const correctFields = {
  entryId: EntryId,
  text: Schema.Trim.pipe(
    Schema.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(maxEntryTextCharacters)
    ),
    Schema.annotate({
      description: `For correct: the right text, exactly in the words of the Owner from this message. At most ${maxEntryTextCharacters} characters.`,
    })
  ),
};

const deleteFields = { entryIds: Schema.NonEmptyArray(EntryId) };

const WorkLogChatInput = Schema.Union([
  Schema.Struct({ op: Schema.Literal("list"), ...listFields }),
  Schema.Struct({ op: Schema.Literal("correct"), ...correctFields }),
  Schema.Struct({ op: Schema.Literal("delete"), ...deleteFields }),
]);

const ShownWorkLogChatInput = Schema.Struct({
  op: Schema.Literals(["list", "correct", "delete"]),
  ...listFields,
  entryId: Schema.optionalKey(correctFields.entryId),
  text: Schema.optionalKey(correctFields.text),
  entryIds: Schema.optionalKey(deleteFields.entryIds),
});

type WorkLogCall = typeof WorkLogChatInput.Type;

export interface WorkLogChatServices extends RecordedToolServices {
  readonly workLog: WorkLog["Service"];
  readonly undos: ChangeUndos["Service"];
  readonly behavior: BehaviorConfig;
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone>>;
}

const entriesText = (entryIds: readonly string[]) =>
  entryIds.length === 1 ? "an entry" : `${entryIds.length} entries`;

const summaryOfCall = (call: WorkLogCall) => {
  switch (call.op) {
    case "list": {
      return "List the Work Log";
    }
    case "correct": {
      return `Correct an entry of the Work Log to: ${call.text}`;
    }
    case "delete": {
      return `Delete ${entriesText(call.entryIds)} of the Work Log`;
    }
    default: {
      return call satisfies never;
    }
  }
};

const targetLabelOfCall = (call: WorkLogCall): TargetLabel => {
  switch (call.op) {
    case "list": {
      return {};
    }
    case "correct": {
      return sameTarget(
        `correction of a Work Log entry to ${targetTitle(call.text)}`,
        spokenChange("change", `my work notes to ${targetTitle(call.text)}`, [
          spokenNameOf(call.text),
        ])
      );
    }
    case "delete": {
      return sameTarget(
        `deletion of ${entriesText(call.entryIds)} of the Work Log`,
        spokenChange("delete", `${entriesText(call.entryIds)} of my work notes`)
      );
    }
    default: {
      return call satisfies never;
    }
  }
};

const isInOwnWords = (burst: Option.Option<Burst>, text: string) =>
  Option.exists(Option.flatMap(burst, ownWordsOf), (words) =>
    textFoundInWords(text, words)
  );

export const workLogChatTool = (
  {
    workLog,
    undos,
    behavior,
    ownerTimeZone,
    eventId,
    progress,
    redactor,
  }: WorkLogChatServices,
  burst: Option.Option<Burst>
) => {
  const ensureEntries = Effect.fnUntraced(function* ensureEntries(
    entryIds: readonly string[]
  ) {
    const found = yield* workLog.byIds(entryIds);
    if (found.length !== new Set(entryIds).size) {
      return yield* new ToolFailed({ message: unknownEntryMessage });
    }
  });

  const checkedCall = Effect.fnUntraced(
    function* checkedCall(call: WorkLogCall) {
      if (call.op === "correct" && !isInOwnWords(burst, call.text)) {
        return yield* new ToolFailed({
          message: correctionNeedsOwnerWordsMessage,
        });
      }
      if (call.op !== "list") {
        yield* ensureEntries(
          call.op === "correct" ? [call.entryId] : call.entryIds
        );
      }
      return call;
    },
    Effect.mapError((failure) =>
      failure instanceof ToolFailed
        ? failure
        : new ToolFailed({ message: workLogNotChangedMessage })
    )
  );

  const recordUndo = (toolCallId: string, change: WorkLogChange) =>
    undos
      .record({
        eventId,
        toolCallId,
        inverse: { _tag: "RestoreWorkLogEntries", ...change },
      })
      .pipe(Effect.orDie);

  const runCall = Effect.fnUntraced(function* runCall(
    call: WorkLogCall,
    { toolCallId }: Pick<WorkCall, "toolCallId">
  ) {
    switch (call.op) {
      case "list": {
        const { subjectId, olderThan } = call;
        return outputOfPage(
          yield* workLog.pageForOwner(
            { subjectId, olderThan },
            { behavior, timeZone: yield* ownerTimeZone }
          )
        );
      }
      case "correct": {
        yield* recordUndo(
          toolCallId,
          yield* workLog.correct(call.entryId, call.text)
        );
        return { corrected: call.entryId };
      }
      case "delete": {
        yield* recordUndo(toolCallId, yield* workLog.remove(call.entryIds));
        return { deleted: call.entryIds };
      }
      default: {
        return call satisfies never;
      }
    }
  });

  return recordedTool<WorkLogCall, JSONValue, unknown, WorkLogCall>(
    { eventId, progress, redactor },
    {
      name: workLogToolName,
      ability: {
        group: "Work Logs",
        hint: "Show or change what repeated work found.",
      },
      description:
        'Read or change the Work Log: what each run of a Scheduled Task or a watch did, found, and left for the next run. Use list when the Owner asks what a repeated work found or did, for example "what did the flat search find this week?". Use correct with entryId and text when the Owner says that an entry is wrong, and delete with entryIds when they want an entry gone.',
      inputSchema: WorkLogChatInput,
      shownInputSchema: ShownWorkLogChatInput,
      callClass: "Read",
      callClassOfInput: ({ op }) => (op === "list" ? "Read" : "Undoable"),
      decidingValues: (call) =>
        call.op === "delete"
          ? workLogRecordsOf(workLog).pipe(
              Effect.map((records) =>
                targetArguments("entryIds", call.entryIds, records)
              )
            )
          : noDecidingValues(),
      change: ({ op }) =>
        op === "list" ? changingNothing() : changing("change to a Work Log"),
      undoable: ({ op }) => op !== "list",
      changesSeveralRecords: (call) =>
        call.op === "delete" && namesSeveral(undefined, call.entryIds),
      resolve: checkedCall,
      targetLabel: targetLabelOfCall,
      approvalSummary: summaryOfCall,
      failureMessage: workLogNotChangedMessage,
      work: runCall,
    }
  );
};
