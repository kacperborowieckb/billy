import { Effect, DateTime } from "effect";

import type { ContactDetails } from "../contact-details/contact-details.ts";
import type { GoalPlans } from "../goal-plan/goal-plans.ts";
import type { FollowUpHabits } from "../night-review/follow-up-habits.ts";
import type { Notes } from "../notes/notes.ts";
import type { PlannedJobs } from "../planned-job/planned-jobs.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { Profile } from "../profile/profile.ts";
import type { Routines } from "../routine/routines.ts";
import type { Schedules } from "../schedule/schedules.ts";
import type { WorkLog } from "../work-log/work-log.ts";
import { isPageInverse, isPageUnchangedSince } from "./page-inverse.ts";
import type { PagesOfUndo } from "./page-inverse.ts";
import { isSetInverse, partsOfSet } from "./set-inverse.ts";
import type { UndoInverse } from "./undo-inverse.ts";

export interface InverseServices {
  readonly schedules: Schedules["Service"];
  readonly notes: Notes["Service"];
  readonly preferences: OwnerPreferences["Service"];
  readonly profile: Profile["Service"];
  readonly contactDetails: ContactDetails["Service"];
  readonly routines: Routines["Service"];
  readonly followUpHabits: FollowUpHabits["Service"];
  readonly goalPlans: GoalPlans["Service"];
  readonly plannedJobs: PlannedJobs["Service"];
  readonly workLog: WorkLog["Service"];
  readonly billyPages: PagesOfUndo;
}

const openLoopFieldsOf = ({
  kind,
  dueAt,
}: {
  readonly kind: string;
  readonly dueAt?: string | undefined;
}) => ({
  kind,
  ...(dueAt === undefined ? {} : { dueAt: DateTime.makeUnsafe(dueAt) }),
});

export const closedOpenLoopOf = (
  inverse: Extract<UndoInverse, { _tag: "ReopenOpenLoop" }>
) => ({
  noteId: inverse.noteId,
  closedCheckedAt: inverse.closed.checkedAt,
  closed: {
    _tag: "Closed" as const,
    reason: inverse.closed.reason,
    ...openLoopFieldsOf(inverse.closed),
  },
});

export const openOpenLoopOf = (
  inverse: Extract<UndoInverse, { _tag: "ReopenOpenLoop" }>
) => ({ _tag: "Open" as const, ...openLoopFieldsOf(inverse.earlier) });

export interface ServiceToolPins {
  readonly isPinnedServiceTool: (
    catalogId: string,
    tool: string
  ) => Effect.Effect<boolean, unknown>;
}

export type NoteInverse = Extract<
  UndoInverse,
  {
    _tag:
      | "RemoveNote"
      | "ReopenOpenLoop"
      | "RestoreNote"
      | "RestoreReplacedNote";
  }
>;

export const isNoteInverse = (inverse: UndoInverse): inverse is NoteInverse =>
  inverse._tag === "RemoveNote" ||
  inverse._tag === "ReopenOpenLoop" ||
  inverse._tag === "RestoreNote" ||
  inverse._tag === "RestoreReplacedNote";

const isNoteUnchangedSince = (
  notes: InverseServices["notes"],
  inverse: NoteInverse
): Effect.Effect<boolean, unknown> => {
  switch (inverse._tag) {
    case "ReopenOpenLoop": {
      return notes.isUnchangedSinceClose(closedOpenLoopOf(inverse));
    }
    case "RestoreNote": {
      return notes.isUnchangedSinceEdit(inverse);
    }
    case "RemoveNote": {
      return notes.isUnchangedSinceCapture(inverse);
    }
    case "RestoreReplacedNote": {
      return notes.isUnchangedSinceReplace(inverse);
    }
    default: {
      return inverse satisfies never;
    }
  }
};

const isPartStillValid = (
  {
    schedules,
    notes,
    preferences,
    profile,
    contactDetails,
    routines,
    followUpHabits,
    goalPlans,
    plannedJobs,
    workLog,
    billyPages,
    isPinnedServiceTool,
  }: InverseServices & ServiceToolPins,
  inverse: UndoInverse
): Effect.Effect<boolean, unknown> => {
  if (isNoteInverse(inverse)) {
    return isNoteUnchangedSince(notes, inverse);
  }
  if (isPageInverse(inverse)) {
    return isPageUnchangedSince(billyPages, inverse);
  }
  switch (inverse._tag) {
    case "CancelSchedule": {
      return schedules.isUnchangedSinceSet(inverse);
    }
    case "RestoreSchedule": {
      return schedules.isUnchangedSinceCancel(inverse);
    }
    case "RestoreScheduleEdit": {
      return schedules.isUnchangedSinceEdit(inverse);
    }
    case "RestoreTimeZone": {
      return preferences.isUnchangedSince({
        key: "time_zone",
        after: inverse.after,
      });
    }
    case "RestoreProfileEntry": {
      return profile.isFactUnchanged(inverse);
    }
    case "RestoreContactDetail": {
      return contactDetails.isUnchangedSince(inverse);
    }
    case "RemoveFollowUpHabit": {
      return followUpHabits.isActive(inverse.habitId);
    }
    case "RestoreEntries": {
      return routines.areEntriesUnchanged(inverse.changes);
    }
    case "RestorePreference": {
      return preferences.isUnchangedSince(inverse);
    }
    case "RestoreStyleRules": {
      return profile.areStyleRulesUnchanged(inverse.styleRuleIdsAfter);
    }
    case "DeleteRoutine": {
      return routines.isUnchangedSinceSetUp(inverse);
    }
    case "RestoreCoaching": {
      return Effect.forEach(inverse.restores, (restore) =>
        preferences.isUnchangedSince(restore)
      ).pipe(Effect.map((unchanged) => unchanged.every(Boolean)));
    }
    case "RestoreGoalPlan": {
      return goalPlans.isUnchangedSince(inverse);
    }
    case "RestorePlannedJob": {
      return plannedJobs.isUnchangedSince(inverse);
    }
    case "RestoreWorkLogEntries": {
      return workLog.isUnchangedSince(inverse);
    }
    case "RestoreRoutine": {
      return routines.isUnchangedSinceChange(inverse);
    }
    case "ReverseServiceChange": {
      return isPinnedServiceTool(inverse.catalogId, inverse.tool);
    }
    default: {
      return inverse satisfies never;
    }
  }
};

export const isInverseStillValid = (
  services: InverseServices & ServiceToolPins,
  inverse: UndoInverse
): Effect.Effect<boolean, unknown> =>
  isSetInverse(inverse)
    ? Effect.forEach(partsOfSet(inverse), (part) =>
        isPartStillValid(services, part)
      ).pipe(Effect.map((valid) => valid.includes(true)))
    : isPartStillValid(services, inverse);
