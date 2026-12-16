import { and, asc, eq, isNotNull, isNull, notExists } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { schedules } from "../personal-agent/storage-schema.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { reminderChecks } from "./reminder-check-schema.ts";
import type { ReminderCheckResult } from "./reminder-check-values.ts";
import { remindersToCheck } from "./reminders-to-check.ts";

export interface ClaimedReminder {
  readonly checkId: string;
  readonly scheduleId: string;
  readonly changedAt: string;
}

export interface SaidDone {
  readonly turnEventId: string;
  readonly words: string;
  readonly ownerMessagesThrough: number;
}

export type ReminderCheckOutcome =
  | { readonly result: "help"; readonly help: string }
  | { readonly result: "done"; readonly done: SaidDone }
  | {
      readonly result: Exclude<
        ReminderCheckResult,
        "checking" | "help" | "done"
      >;
    };

export interface SkippedReminder {
  readonly scheduleId: string;
  readonly text: string;
  readonly dueLabel: string;
  readonly words: string;
}

const columnsOf = (outcome: ReminderCheckOutcome) => ({
  result: outcome.result,
  ...(outcome.result === "help" ? { help: outcome.help } : {}),
  ...(outcome.result === "done"
    ? {
        turnEventId: outcome.done.turnEventId,
        doneWords: outcome.done.words,
        ownerMessagesThrough: outcome.done.ownerMessagesThrough,
      }
    : {}),
});

const makeReminderChecks = Effect.gen(function* makeReminderChecksEffect() {
  const { database } = yield* AgentStorage;

  const deletePassed = database.delete(reminderChecks).where(
    and(
      isNull(reminderChecks.skippedAt),
      notExists(
        database
          .select({ one: schedules.scheduleId })
          .from(schedules)
          .where(
            and(
              eq(schedules.scheduleId, reminderChecks.scheduleId),
              eq(schedules.state, "active"),
              eq(schedules.nextDueAt, reminderChecks.dueAt)
            )
          )
      )
    )
  );

  const claimDue = (leadMillis: number) =>
    database.transaction(() =>
      Effect.gen(function* claimDueEffect() {
        const now = DateTime.formatIso(yield* DateTime.now);
        const due = (yield* remindersToCheck(database, leadMillis)).filter(
          ({ checkAt }) => checkAt <= now
        );
        if (due.length === 0) {
          return [];
        }
        yield* deletePassed;
        return yield* Effect.forEach(due, ({ reminder }) => {
          const checkId = crypto.randomUUID();
          return database
            .insert(reminderChecks)
            .values({
              checkId,
              scheduleId: reminder.scheduleId,
              dueAt: reminder.nextDueAt,
              scheduleChangedAt: reminder.changedAt,
              checkedAt: now,
              result: "checking",
            })
            .pipe(
              Effect.as<ClaimedReminder>({
                checkId,
                scheduleId: reminder.scheduleId,
                changedAt: reminder.changedAt,
              })
            );
        });
      })
    );

  const recordOutcome = (checkId: string, outcome: ReminderCheckOutcome) =>
    database
      .update(reminderChecks)
      .set(columnsOf(outcome))
      .where(
        and(
          eq(reminderChecks.checkId, checkId),
          eq(reminderChecks.result, "checking")
        )
      )
      .pipe(Effect.asVoid);

  const outcomeFor = Effect.fnUntraced(function* outcomeFor({
    scheduleId,
    nextDueAt,
    changedAt,
  }: Schedule) {
    const [row] = yield* database
      .select()
      .from(reminderChecks)
      .where(
        and(
          eq(reminderChecks.scheduleId, scheduleId),
          eq(reminderChecks.dueAt, DateTime.formatIso(nextDueAt)),
          eq(reminderChecks.scheduleChangedAt, DateTime.formatIso(changedAt))
        )
      );
    return Option.fromNullishOr(row);
  });

  const recordSkipped = Effect.fnUntraced(function* recordSkipped(
    checkId: string,
    dueLabel: string
  ) {
    yield* database
      .update(reminderChecks)
      .set({ skippedAt: DateTime.formatIso(yield* DateTime.now), dueLabel })
      .where(eq(reminderChecks.checkId, checkId));
  });

  const isWaitingForBrief = and(
    isNotNull(reminderChecks.skippedAt),
    isNull(reminderChecks.shownAt)
  );

  const planForBrief = (briefEventId: string) =>
    database
      .update(reminderChecks)
      .set({ briefEventId })
      .where(isWaitingForBrief)
      .returning({ checkId: reminderChecks.checkId })
      .pipe(Effect.map((planned) => planned.length));

  const recordShown = Effect.fnUntraced(function* recordShown(
    briefEventId: string
  ) {
    yield* database
      .update(reminderChecks)
      .set({ shownAt: DateTime.formatIso(yield* DateTime.now) })
      .where(
        and(isWaitingForBrief, eq(reminderChecks.briefEventId, briefEventId))
      );
  });

  const skippedOfBrief = (briefEventId: string) =>
    database
      .select({
        scheduleId: reminderChecks.scheduleId,
        text: schedules.text,
        dueLabel: reminderChecks.dueLabel,
        words: reminderChecks.doneWords,
      })
      .from(reminderChecks)
      .innerJoin(schedules, eq(schedules.scheduleId, reminderChecks.scheduleId))
      .where(eq(reminderChecks.briefEventId, briefEventId))
      .orderBy(asc(reminderChecks.dueAt))
      .pipe(
        Effect.map((rows) =>
          rows.map(({ words, dueLabel, ...skipped }): SkippedReminder => ({
            ...skipped,
            dueLabel: dueLabel ?? "",
            words: words ?? "",
          }))
        )
      );

  return {
    claimDue,
    recordOutcome,
    outcomeFor,
    recordSkipped,
    planForBrief,
    recordShown,
    skippedOfBrief,
  };
});

export class ReminderChecks extends Context.Service<
  ReminderChecks,
  Effect.Success<typeof makeReminderChecks>
>()("ReminderChecks") {
  static readonly layer = Layer.effect(ReminderChecks, makeReminderChecks);
}
