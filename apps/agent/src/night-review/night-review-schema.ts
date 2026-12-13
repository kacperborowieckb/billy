import {
  check,
  index,
  integer,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import type { Schema } from "effect";

import { valueIn } from "../check-values.ts";
import {
  followUpGroups,
  followUpHabitKinds,
} from "./follow-up-habit-values.ts";
import {
  nightReviewChangeKinds,
  nightReviewSteps,
} from "./night-review-values.ts";
import type { StepOutcome } from "./step-outcome.ts";

export const nightReviewStepStates = sqliteTable(
  "night_review_steps",
  {
    step: text("step", { enum: nightReviewSteps }).primaryKey(),
    cursor: text("cursor", { mode: "json" }).$type<Schema.Json>().notNull(),
    failedNights: integer("failed_nights").notNull().default(0),
    failedInputEnd: text("failed_input_end", {
      mode: "json",
    }).$type<Schema.Json>(),
    lastRunEventId: text("last_run_event_id"),
    lastOutcome: text("last_outcome", { mode: "json" }).$type<StepOutcome>(),
  },
  (table) => [
    check(
      "night_review_steps_step_check",
      valueIn(table.step, nightReviewSteps)
    ),
  ]
);

export const profileQuestions = sqliteTable("profile_questions", {
  entryId: text("entry_id").primaryKey(),
  turnEventId: text("turn_event_id").notNull(),
  openedAt: text("opened_at").notNull(),
  briefEventId: text("brief_event_id"),
  askedAt: text("asked_at"),
});

export const nightReviewChanges = sqliteTable(
  "night_review_changes",
  {
    changeId: text("change_id").primaryKey(),
    runEventId: text("run_event_id").notNull(),
    kind: text("kind", { enum: nightReviewChangeKinds }).notNull(),
    noteIds: text("note_ids", { mode: "json" })
      .$type<readonly string[]>()
      .notNull(),
    messageEventId: text("message_event_id"),
    recordedAt: text("recorded_at").notNull(),
    briefEventId: text("brief_event_id"),
    shownAt: text("shown_at"),
  },
  (table) => [
    index("night_review_changes_recorded").on(table.recordedAt),
    check(
      "night_review_changes_kind_check",
      valueIn(table.kind, nightReviewChangeKinds)
    ),
  ]
);

export const followUpHabits = sqliteTable(
  "follow_up_habits",
  {
    group: text("follow_up_group", { enum: followUpGroups }).primaryKey(),
    habitId: text("habit_id").notNull().unique(),
    habit: text("habit", { enum: followUpHabitKinds }).notNull(),
    learnedAt: text("learned_at").notNull(),
  },
  (table) => [
    check("follow_up_habits_group_check", valueIn(table.group, followUpGroups)),
    check(
      "follow_up_habits_habit_check",
      valueIn(table.habit, followUpHabitKinds)
    ),
  ]
);
