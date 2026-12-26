import { Effect, Option } from "effect";

import { routineIdsOfEntryChanges } from "../routine/entry-state.ts";
import { openLoopParts } from "./set-inverse.ts";
import type { InverseServices } from "./undo-inverse-state.ts";
import type { UndoInverse } from "./undo-inverse.ts";
import { changedMutesOf } from "./undo-target-label.ts";

type LabelTrustServices = Pick<
  InverseServices,
  "notes" | "routines" | "goalPlans" | "billyPages"
>;

const hasUntrustedNote = (
  { notes }: LabelTrustServices,
  noteIds: readonly string[]
) =>
  notes
    .byIds(noteIds)
    .pipe(
      Effect.map((found) =>
        found.some(({ trustLevel }) => trustLevel === "untrusted")
      )
    );

const hasUntrustedRoutine = (
  { routines }: LabelTrustServices,
  routineIds: readonly string[]
) =>
  Effect.forEach(routineIds, routines.byId).pipe(
    Effect.map((found) =>
      found.some(Option.exists(({ trustLevel }) => trustLevel === "untrusted"))
    )
  );

const hasUntrustedGoal = (
  { goalPlans }: LabelTrustServices,
  goalPlanIds: readonly string[]
) =>
  goalPlans.list.pipe(
    Effect.map((plans) =>
      plans.some(
        ({ goalPlanId, notesTrustLevel }) =>
          goalPlanIds.includes(goalPlanId) && notesTrustLevel === "untrusted"
      )
    )
  );

const hasUntrustedMute = (
  services: LabelTrustServices,
  inverse: Extract<UndoInverse, { readonly _tag: "RestorePreference" }>
) => {
  const { openLoopIds, goalPlanIds, kinds } = changedMutesOf(inverse);
  return kinds.length > 0
    ? Effect.succeed(true)
    : Effect.all([
        hasUntrustedNote(services, openLoopIds),
        hasUntrustedGoal(services, goalPlanIds),
      ]).pipe(Effect.map((found) => found.includes(true)));
};

const tagsWithOwnWords = [
  "RemoveFollowUpHabit",
  "RestoreCoaching",
  "RestoreContactDetail",
  "RestorePlannedJob",
  "RestoreProfileEntry",
  "RestoreStyleRules",
  "RestoreTimeZone",
  "RestoreWorkLogEntries",
  "ReverseServiceChange",
] as const;

const hasLabelInOwnWords = (
  inverse: UndoInverse
): inverse is Extract<
  UndoInverse,
  { readonly _tag: (typeof tagsWithOwnWords)[number] }
> => tagsWithOwnWords.some((tag) => tag === inverse._tag);

export const isUndoLabelUntrusted = (
  services: LabelTrustServices,
  inverse: UndoInverse
): Effect.Effect<boolean, unknown> => {
  if (hasLabelInOwnWords(inverse)) {
    return Effect.succeed(false);
  }
  switch (inverse._tag) {
    case "RemoveNote": {
      return Effect.succeed(inverse.after.trustLevel === "untrusted");
    }
    case "RestoreNote": {
      return Effect.succeed(inverse.earlier.trustLevel === "untrusted");
    }
    case "ReopenOpenLoop": {
      return hasUntrustedNote(
        services,
        openLoopParts(inverse).map(({ noteId }) => noteId)
      );
    }
    case "RestoreReplacedNote": {
      return hasUntrustedNote(services, [
        inverse.noteId,
        inverse.replacedByNoteId,
      ]);
    }
    case "RestorePreference": {
      return inverse.key === "muted_proactive_messages"
        ? hasUntrustedMute(services, inverse)
        : Effect.succeed(false);
    }
    case "DeleteRoutine": {
      return hasUntrustedRoutine(services, [inverse.routineId]);
    }
    case "RestoreEntries": {
      return hasUntrustedRoutine(
        services,
        routineIdsOfEntryChanges(inverse.changes)
      );
    }
    case "RestoreGoalPlan": {
      return Effect.succeed(inverse.earlier.notesTrustLevel === "untrusted");
    }
    case "RestorePage":
    case "RestorePageVersion": {
      return services.billyPages
        .currentNameOf(inverse.pageId)
        .pipe(
          Effect.map(
            Option.exists(({ trustLevel }) => trustLevel === "untrusted")
          )
        );
    }
    case "CancelSchedule":
    case "RestoreRoutine":
    case "RestoreSchedule":
    case "RestoreScheduleEdit": {
      return Effect.succeed(true);
    }
    default: {
      return inverse satisfies never;
    }
  }
};
