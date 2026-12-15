import { DateTime, Effect, Option, Schema } from "effect";

import { markUntrustedContent } from "../notes/note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { isInverseStillValid } from "../receipt/undo-inverse-state.ts";
import type { ServiceToolPins } from "../receipt/undo-inverse-state.ts";
import type { UndoInverse } from "../receipt/undo-inverse.ts";
import { undoTargetLabelOf } from "../receipt/undo-target-label.ts";
import type { UndoLabelServices } from "../receipt/undo-target-label.ts";
import { localTimeOf } from "../time/local-time.ts";
import { countedFollowUps } from "./counted-follow-ups.ts";
import { followUpHabitText } from "./follow-up-habit-words.ts";
import { countedDays, numbersOfGroup } from "./follow-up-patterns.ts";
import { listMemoryChangesToolName } from "./list-memory-changes-tool-name.ts";
import { memoryChangeWords } from "./memory-change-words.ts";
import type {
  NightReviewStore,
  StoredNightReviewChange,
} from "./night-review-store.ts";

export const memoryChangesNotListedMessage =
  "The changes could not be listed. Tell the Owner that you could not look at what changed in your memory.";

export const memoryChangesPerPage = 10;

export interface ListMemoryChangesServices
  extends RecordedToolServices, UndoLabelServices, ServiceToolPins {
  readonly nightReview: NightReviewStore["Service"];
  readonly proactiveMessages: Pick<
    ProactiveMessages["Service"],
    "followUpsWithClearLabel"
  >;
}

const ListMemoryChangesInput = Schema.Struct({
  offset: Schema.optionalKey(
    Schema.Int.pipe(
      Schema.check(Schema.isGreaterThanOrEqualTo(0)),
      Schema.annotate({
        description: `How many of the newest changes to skip. The default is 0. Use the number of changes that you already have to get the next page of ${memoryChangesPerPage}.`,
      })
    )
  ),
});

const isLabelUntrusted = (
  { notes }: Pick<ListMemoryChangesServices, "notes">,
  inverse: UndoInverse
) =>
  inverse._tag === "ReopenOpenLoop"
    ? notes
        .byIds([inverse.noteId])
        .pipe(
          Effect.map((found) =>
            found.some(({ trustLevel }) => trustLevel === "untrusted")
          )
        )
    : Effect.succeed(false);

const aboutOf = Effect.fnUntraced(function* aboutOf(
  services: ListMemoryChangesServices,
  inverse: UndoInverse
) {
  const label = yield* undoTargetLabelOf(services, inverse);
  if (label === undefined) {
    return null;
  }
  return (yield* isLabelUntrusted(services, inverse))
    ? markUntrustedContent(label)
    : label;
});

const undoStateOf = (
  services: ListMemoryChangesServices,
  { undo }: StoredNightReviewChange
) =>
  undo.undone
    ? Effect.succeed("undone" as const)
    : isInverseStillValid(services, undo.inverse).pipe(
        Effect.map((valid) =>
          valid ? ("can_be_undone" as const) : ("changed_since" as const)
        )
      );

const replacingNoteOf = ({ undo: { inverse } }: StoredNightReviewChange) =>
  inverse._tag === "RestoreReplacedNote"
    ? { replacedBy: targetTitle(inverse.replacingText) }
    : {};

const listedChange = Effect.fnUntraced(function* listedChange(
  services: ListMemoryChangesServices,
  timeZone: DateTime.TimeZone,
  stored: StoredNightReviewChange
) {
  const { change, reason } = memoryChangeWords[stored.kind];
  return {
    undoItemId: stored.undo.itemId,
    changedAt: localTimeOf(DateTime.makeUnsafe(stored.recordedAt), timeZone),
    change,
    about: yield* aboutOf(services, stored.undo.inverse),
    ...replacingNoteOf(stored),
    reason,
    noteIds: stored.noteIds,
    undo: yield* undoStateOf(services, stored),
  };
});

const listedHabits = Effect.fnUntraced(function* listedHabits(
  { followUpHabits, nightReview, proactiveMessages }: ListMemoryChangesServices,
  timeZone: DateTime.TimeZone
) {
  const active = yield* followUpHabits.active;
  if (active.length === 0) {
    return [];
  }
  const followUps = yield* countedFollowUps(proactiveMessages, timeZone);
  const learned = yield* nightReview.standingChanges("habit");
  return active.map((habit) => ({
    habit: followUpHabitText(habit),
    numbers: { days: countedDays, ...numbersOfGroup(followUps, habit.group) },
    undoItemId:
      learned.find(
        ({ undo: { inverse } }) =>
          inverse._tag === "RemoveFollowUpHabit" &&
          inverse.habitId === habit.habitId
      )?.undo.itemId ?? null,
  }));
});

export const listMemoryChangesTool = (services: ListMemoryChangesServices) =>
  recordedTool(services, {
    name: listMemoryChangesToolName,
    ability: {
      group: "Undo",
      hint: "List what you changed in your memory at night, and the habits that you learned about your follow-ups.",
    },
    description: `List what you changed in your memory by yourself at night, newest first: the date, what changed, the reason, and the id for an undo. Also list your active Follow-up Habits in followUpHabits: the habit, the undo id, and its numbers of the last days (usefulPercent of the clearLabels follow-ups at that time, against usefulPercentOfOthers of the clearLabelsOfOthers follow-ups at all other times). For a replaced Note, about is the old Note and replacedBy is the Note that stands for it. Call it when the Owner asks what you changed in your memory, asks why or when you write by yourself, or wants to undo such a change. Returns ${memoryChangesPerPage} at a time, with the total count and nextOffset: call it again with that offset for the next page, or stop when it is null. The undo field says if a change can still be undone, is already undone, or cannot be undone because the item changed since. An empty list means that you changed nothing by yourself.`,
    inputSchema: ListMemoryChangesInput,
    callClass: "Read",
    failureMessage: memoryChangesNotListedMessage,
    work: Effect.fnUntraced(function* listMemoryChangesEffect({ offset = 0 }) {
      const { changes, total } = yield* services.nightReview.changesPage({
        offset,
        limit: memoryChangesPerPage,
      });
      const timeZone = Option.getOrElse(yield* services.ownerTimeZone, () =>
        DateTime.zoneMakeOffset(0)
      );
      const next = offset + changes.length;
      return {
        changes: yield* Effect.forEach(changes, (stored) =>
          listedChange(services, timeZone, stored)
        ),
        changeCount: total,
        followUpHabits: yield* listedHabits(services, timeZone),
        nextOffset: changes.length > 0 && next < total ? next : null,
      };
    }),
  });
