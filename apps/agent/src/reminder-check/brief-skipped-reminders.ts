import { Effect } from "effect";

import { targetTitle } from "../receipt/target-label.ts";
import { Redactor } from "../tracing/redactor.ts";
import { ReminderChecks } from "./reminder-checks.ts";

export const planSkippedRemindersForBrief = (briefEventId: string) =>
  ReminderChecks.pipe(
    Effect.flatMap(({ planForBrief }) => planForBrief(briefEventId))
  );

export const recordSkippedRemindersShown = (briefEventId: string) =>
  ReminderChecks.pipe(
    Effect.flatMap(({ recordShown }) => recordShown(briefEventId))
  );

const skippedOfBrief = (briefEventId: string) =>
  ReminderChecks.pipe(
    Effect.flatMap((checks) => checks.skippedOfBrief(briefEventId))
  );

export const briefSkippedRemindersSection = (skippedCount: number) =>
  skippedCount === 0
    ? []
    : [
        `Code adds under this Brief: ${skippedCount === 1 ? "a line about one Reminder" : `lines about ${skippedCount} Reminders`} that you did not send, because the Owner had said that it was done. Do not write about that yourself. Send the Brief also when there is nothing else to say.`,
      ];

export const briefSkippedReminderLinesOf = Effect.fnUntraced(
  function* briefSkippedReminderLinesOf(eventId: string) {
    const { redact } = yield* Redactor;
    return (yield* skippedOfBrief(eventId)).map(
      ({ text, dueLabel, words }) =>
        `Skipped your Reminder ${targetTitle(redact(text))} (${dueLabel}), because you said: ${targetTitle(words)}`
    );
  }
);

export const briefSkippedRemindersTextForModel = Effect.fnUntraced(
  function* briefSkippedRemindersTextForModel(eventId: string) {
    const skipped = yield* skippedOfBrief(eventId);
    return skipped.length === 0
      ? []
      : [
          `(Lines that code added under this message. You did not send these Reminders, because the Owner had said that it was done: ${skipped.map(({ scheduleId, dueLabel }) => `${scheduleId} (${dueLabel})`).join(", ")}. A repeating Reminder still comes the next time.)`,
        ];
  }
);
