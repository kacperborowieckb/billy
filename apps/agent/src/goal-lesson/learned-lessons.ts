import { DateTime } from "effect";

import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import type { GoalHelp } from "../quiet-look/goal-help.ts";
import { localDayOf } from "../time/local-time.ts";
import {
  daysKindStops,
  notUsefulBeforeStop,
  selfStartedKinds,
} from "./goal-lesson-values.ts";
import type { SelfStartedKind } from "./goal-lesson-values.ts";
import { lessonOfKind } from "./goal-lesson.ts";
import type { GoalLesson } from "./goal-lesson.ts";

export interface LearnedLesson {
  readonly kind: SelfStartedKind;
  readonly lesson: "stopped" | "own_message" | "stopped_by_owner";
  readonly reason: string;
}

interface LocalNow {
  readonly now: DateTime.Utc;
  readonly timeZone: DateTime.TimeZone;
}

const learnedOf = (
  lesson: GoalLesson,
  dayOf: (instant: DateTime.Utc) => string
): Omit<LearnedLesson, "kind"> | undefined => {
  switch (lesson._tag) {
    case "New": {
      return;
    }
    case "OwnMessage": {
      return {
        lesson: "own_message",
        reason: `The Owner used a result of this kind (counted on ${dayOf(DateTime.makeUnsafe(lesson.usefulAt))}), so a later one can be a message of its own when its time matters.`,
      };
    }
    case "Stopped": {
      return {
        lesson: "stopped",
        reason: `The Owner did not want ${notUsefulBeforeStop} results of this kind in a row (the last counted on ${dayOf(DateTime.makeUnsafe(lesson.since))}), so Billy brings none for ${daysKindStops} days, until ${dayOf(lesson.until)}.`,
      };
    }
    case "StoppedByOwner": {
      return {
        lesson: "stopped_by_owner",
        reason: `The Owner asked Billy to stop this on ${dayOf(DateTime.makeUnsafe(lesson.at))}. It stays stopped until the Owner says otherwise.`,
      };
    }
    default: {
      return lesson satisfies never;
    }
  }
};

export const learnedLessonsOf = (
  plan: GoalPlan,
  helps: readonly GoalHelp[],
  { now, timeZone }: LocalNow
): readonly LearnedLesson[] =>
  selfStartedKinds.flatMap((kind) => {
    const learned = learnedOf(
      lessonOfKind(plan, kind, { helps, now }),
      (instant) => localDayOf(instant, timeZone)
    );
    return learned === undefined ? [] : [{ kind, ...learned }];
  });
