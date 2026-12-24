import { DateTime, Effect, Option, Schema } from "effect";

import { countedFollowUps } from "../night-review/counted-follow-ups.ts";
import { followUpHabitText } from "../night-review/follow-up-habit-words.ts";
import {
  countedDays,
  numbersOfGroup,
} from "../night-review/follow-up-patterns.ts";
import { nightChangeWords } from "../night-review/night-change-words.ts";
import type { NightReviewStore } from "../night-review/night-review-store.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { localTimeOf } from "../time/local-time.ts";
import type { RecordedUndo } from "./change-undos.ts";
import { hasDonePrefix } from "./done-prefix.ts";
import { listChangesToolName } from "./list-changes-tool-name.ts";
import type {
  ListedChange,
  ListedChangesPage,
  NightChange,
} from "./listed-changes.ts";
import { reversedChangeWordsOf } from "./reversed-change.ts";
import { targetTitle } from "./target-label.ts";
import { isInverseStillValid } from "./undo-inverse-state.ts";
import type { ServiceToolPins } from "./undo-inverse-state.ts";
import type { UndoInverse } from "./undo-inverse.ts";
import { isUndoLabelUntrusted } from "./undo-label-trust.ts";
import { undoTargetLabelOf } from "./undo-target-label.ts";
import type { UndoLabelServices } from "./undo-target-label.ts";

export const changesNotListedMessage =
  "The changes could not be listed. Tell the Owner that you could not look at what you changed.";

export const changesPerPage = 10;

export interface ListChangesServices
  extends RecordedToolServices, UndoLabelServices, ServiceToolPins {
  readonly listedChangesPage: ListedChangesPage;
  readonly nightReview: Pick<NightReviewStore["Service"], "standingChanges">;
  readonly proactiveMessages: Pick<
    ProactiveMessages["Service"],
    "followUpsWithClearLabel"
  >;
}

const ListChangesInput = Schema.Struct({
  offset: Schema.optionalKey(
    Schema.Int.pipe(
      Schema.check(Schema.isGreaterThanOrEqualTo(0)),
      Schema.annotate({
        description: `How many of the newest changes to skip. The default is 0. Use the number of changes that you already have to get the next page of ${changesPerPage}.`,
      })
    )
  ),
});

type ChangeWithUndo = Extract<ListedChange, { readonly _tag: "WithUndo" }>;

const undoStateOf = (services: ListChangesServices, { undo }: ChangeWithUndo) =>
  undo.undone
    ? Effect.succeed("undone" as const)
    : isInverseStillValid(services, undo.inverse).pipe(
        Effect.map((valid) =>
          valid ? ("can_be_undone" as const) : ("changed_since" as const)
        )
      );

const replacingNoteOf = (
  inverse: UndoInverse,
  mark: (text: string) => string
) =>
  inverse._tag === "RestoreReplacedNote"
    ? { replacedBy: mark(targetTitle(inverse.replacingText)) }
    : {};

const wordsOfChat = ({ inverse, ownerLine }: RecordedUndo) => ({
  change:
    inverse._tag === "ReverseServiceChange" && !hasDonePrefix(ownerLine)
      ? markUntrustedContent(ownerLine)
      : reversedChangeWordsOf(inverse).change,
});

const wordsOfNight = ({ kind, noteIds }: NightChange) => ({
  ...nightChangeWords[kind],
  noteIds,
});

const listedChangeWithUndo = Effect.fnUntraced(function* listedChangeWithUndo(
  services: ListChangesServices,
  listed: ChangeWithUndo
) {
  const { undo, night } = listed;
  const isUntrusted = yield* isUndoLabelUntrusted(services, undo.inverse);
  const mark = isUntrusted ? markUntrustedContent : (text: string) => text;
  const label = yield* undoTargetLabelOf(services, undo.inverse);
  return {
    undoItemId: undo.itemId,
    madeIn: night === undefined ? ("chat_or_job" as const) : ("night" as const),
    ...(night === undefined ? wordsOfChat(undo) : wordsOfNight(night)),
    about: label === undefined ? null : mark(label),
    ...replacingNoteOf(undo.inverse, mark),
    undo: yield* undoStateOf(services, listed),
  };
});

const listedChange = Effect.fnUntraced(function* listedChange(
  services: ListChangesServices,
  timeZone: DateTime.TimeZone,
  listed: ListedChange
) {
  const changedAt = localTimeOf(
    DateTime.makeUnsafe(listed.recordedAt),
    timeZone
  );
  return listed._tag === "WithUndo"
    ? { changedAt, ...(yield* listedChangeWithUndo(services, listed)) }
    : {
        changedAt,
        madeIn: "chat_or_job" as const,
        change: listed.change,
        undo: "cannot_be_undone" as const,
      };
});

const listedHabits = Effect.fnUntraced(function* listedHabits(
  { followUpHabits, nightReview, proactiveMessages }: ListChangesServices,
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

export const listChangesTool = (services: ListChangesServices) =>
  recordedTool(services, {
    name: listChangesToolName,
    ability: {
      group: "Undo",
      hint: "List what you changed, in the chat, in jobs, and at night, and the habits that you learned about your follow-ups.",
    },
    description: `List each change that you made in the chat, in jobs, and by yourself at night, newest first, also the changes that no message named: the local time (changedAt), what changed (change), its name (about), and the id for an undo (undoItemId). A change with madeIn night has the reason why you made it. The undo field says if the change can still be undone, is already undone, changed since, so that an undo is refused, or can never be undone. Also list your active Follow-up Habits in followUpHabits: the habit, the undo id, and its numbers of the last days (usefulPercent of the clearLabels follow-ups at that time, against usefulPercentOfOthers of the clearLabelsOfOthers follow-ups at all other times). For a replaced Note, about is the old Note and replacedBy is the Note that stands for it. Returns ${changesPerPage} at a time, with the total count and nextOffset: call it again with that offset for the next page, or stop when it is null. For a question about one day, read pages until a change is older than that day. An empty list means that you changed nothing.`,
    inputSchema: ListChangesInput,
    callClass: "Read",
    failureMessage: changesNotListedMessage,
    work: Effect.fnUntraced(function* listChangesEffect({ offset = 0 }) {
      const { changes, total } = yield* services.listedChangesPage({
        offset,
        limit: changesPerPage,
      });
      const timeZone = Option.getOrElse(yield* services.ownerTimeZone, () =>
        DateTime.zoneMakeOffset(0)
      );
      const next = offset + changes.length;
      return {
        changes: yield* Effect.forEach(changes, (listed) =>
          listedChange(services, timeZone, listed)
        ),
        changeCount: total,
        followUpHabits: yield* listedHabits(services, timeZone),
        nextOffset: changes.length > 0 && next < total ? next : null,
      };
    }),
  });
