import { Schema } from "effect";

import { contactDetailNames } from "../contact-details/contact-detail-names.ts";
import { GoalPlanContentSchema } from "../goal-plan/goal-plan.ts";
import {
  followUpGroups,
  followUpHabitKinds,
} from "../night-review/follow-up-habit-values.ts";
import {
  NoteCaptureSchema,
  NoteEditSchema,
  NoteReplacementSchema,
} from "../notes/note-state.ts";
import { OpenLoopClosedReasonSchema } from "../notes/open-loop.ts";
import {
  ownerPreferenceSources,
  profileEntrySources,
} from "../personal-agent/storage-values.ts";
import { EntryChangeSchema } from "../routine/entry-state.ts";
import { cancelledKinds } from "../schedule/cancelled-kinds.ts";
import { ScheduleFieldsSchema } from "../schedule/schedule-edits.ts";
import { MovedScheduleSchema } from "../schedule/schedule-moves.ts";
import { WorkLogChangeSchema } from "../work-log/work-log-row-state.ts";

const StoredOpenLoopFields = {
  kind: Schema.String,
  dueAt: Schema.optionalKey(Schema.String),
};

export const restorablePreferenceKeys = [
  "quiet_hours",
  "muted_proactive_messages",
  "proactive_message_budget",
  "identity_preset",
  "own_work",
  "detail_level",
] as const;

export const coachingPreferenceKeys = [
  "coaching_level",
  "muted_coaching_signals",
] as const;

const StoredPreferenceSchema = Schema.Struct({
  value: Schema.String,
  source: Schema.Literals(ownerPreferenceSources),
});

const StoredProfileEntrySchema = Schema.Struct({
  entryId: Schema.String,
  source: Schema.Literals(profileEntrySources),
  text: Schema.String,
  addedAt: Schema.String,
});

const cancelledScheduleFields = {
  scheduleId: Schema.String,
  cancelledAt: Schema.String,
  kind: Schema.Literals(cancelledKinds),
};

const profileEntryFields = {
  change: Schema.Literals(["added", "removed"]),
  entry: Schema.Struct({
    ...StoredProfileEntrySchema.fields,
    sourceEventId: Schema.String,
  }),
};

const closedOpenLoopFields = {
  noteId: Schema.String,
  earlier: Schema.Struct(StoredOpenLoopFields),
  closed: Schema.Struct({
    ...StoredOpenLoopFields,
    reason: OpenLoopClosedReasonSchema,
    checkedAt: Schema.String,
  }),
};

const oneOrMore = <Fields extends Schema.Struct.Fields>(fields: Fields) => ({
  ...fields,
  more: Schema.optionalKey(Schema.Array(Schema.Struct(fields))),
});

export const UndoInverseSchema = Schema.Union([
  Schema.TaggedStruct("CancelSchedule", {
    scheduleId: Schema.String,
    changedAt: Schema.String,
  }),
  Schema.TaggedStruct("RestoreSchedule", oneOrMore(cancelledScheduleFields)),
  Schema.TaggedStruct("RestoreScheduleEdit", {
    scheduleId: Schema.String,
    earlier: ScheduleFieldsSchema,
    after: ScheduleFieldsSchema,
    changedAt: Schema.String,
  }),
  Schema.TaggedStruct("RestoreTimeZone", {
    earlier: Schema.optionalKey(StoredPreferenceSchema),
    after: Schema.Struct({
      value: Schema.String,
      changedAt: Schema.String,
    }),
    timeZone: Schema.String,
    movedSchedules: Schema.Array(MovedScheduleSchema),
  }),
  Schema.TaggedStruct("RestoreProfileEntry", oneOrMore(profileEntryFields)),
  Schema.TaggedStruct("RestoreContactDetail", {
    name: Schema.Literals(contactDetailNames),
    setId: Schema.optionalKey(Schema.String),
    endedId: Schema.optionalKey(Schema.String),
  }),
  Schema.TaggedStruct("ReopenOpenLoop", oneOrMore(closedOpenLoopFields)),
  Schema.TaggedStruct("RestoreNote", NoteEditSchema.fields),
  Schema.TaggedStruct("RemoveNote", NoteCaptureSchema.fields),
  Schema.TaggedStruct("RestoreReplacedNote", NoteReplacementSchema.fields),
  Schema.TaggedStruct("RemoveFollowUpHabit", {
    habitId: Schema.String,
    habit: Schema.Literals(followUpHabitKinds),
    group: Schema.Literals(followUpGroups),
  }),
  Schema.TaggedStruct("RestoreEntries", {
    changes: Schema.Array(EntryChangeSchema),
  }),
  Schema.TaggedStruct("RestorePreference", {
    key: Schema.Literals(restorablePreferenceKeys),
    earlier: Schema.optionalKey(StoredPreferenceSchema),
    after: Schema.Struct({
      value: Schema.String,
      changedAt: Schema.String,
    }),
    briefMoved: Schema.optionalKey(Schema.Literal(true)),
  }),
  Schema.TaggedStruct("DeleteRoutine", {
    routineId: Schema.String,
    changedAt: Schema.String,
  }),
  Schema.TaggedStruct("RestoreCoaching", {
    restores: Schema.Array(
      Schema.Struct({
        key: Schema.Literals(coachingPreferenceKeys),
        earlier: Schema.optionalKey(StoredPreferenceSchema),
        after: Schema.Struct({
          value: Schema.String,
          changedAt: Schema.String,
        }),
      })
    ),
  }),
  Schema.TaggedStruct("RestoreRoutine", {
    routineId: Schema.String,
    version: Schema.Int,
    earlier: Schema.Struct({
      version: Schema.Int,
      name: Schema.String,
      trackerVersion: Schema.Int,
    }),
    timeZone: Schema.String,
  }),
  Schema.TaggedStruct("RestoreGoalPlan", {
    goalPlanId: Schema.String,
    version: Schema.Int,
    earlier: GoalPlanContentSchema,
  }),
  Schema.TaggedStruct("RestorePlannedJob", {
    goalPlanId: Schema.String,
    openedId: Schema.optionalKey(Schema.String),
    closedId: Schema.optionalKey(Schema.String),
  }),
  Schema.TaggedStruct("RestorePageVersion", {
    pageId: Schema.String,
    version: Schema.Int,
    earlierVersion: Schema.Int,
  }),
  Schema.TaggedStruct("RestorePage", {
    pageId: Schema.String,
    deletedAt: Schema.String,
    morePageIds: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
  Schema.TaggedStruct("RestoreWorkLogEntries", WorkLogChangeSchema.fields),
  Schema.TaggedStruct("ReverseServiceChange", {
    catalogId: Schema.String,
    changedBy: Schema.String,
    tool: Schema.String,
    arguments: Schema.Record(Schema.String, Schema.Json),
    moreArguments: Schema.optionalKey(
      Schema.Array(Schema.Record(Schema.String, Schema.Json))
    ),
  }),
  Schema.TaggedStruct("RestoreStyleRules", {
    removedAgain: Schema.Array(Schema.String),
    putBack: Schema.Array(StoredProfileEntrySchema),
    styleRuleIdsAfter: Schema.Array(Schema.String),
  }),
]);

export type UndoInverse = typeof UndoInverseSchema.Type;

export const UndoInverseJsonSchema = Schema.fromJsonString(UndoInverseSchema);
