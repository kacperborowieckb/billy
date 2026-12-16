import { DateTime, Effect, Option, Schema } from "effect";

import { helpRulesAfter } from "../goal-lesson/help-rule.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { routinesToolName } from "../routine/routine-tool-names.ts";
import type { Routines } from "../routine/routines.ts";
import type { GoalPlanCall } from "./goal-plan-input.ts";
import { goalPlanToolName } from "./goal-plan-tool-name.ts";
import type { GoalPlanChange } from "./goal-plan-values.ts";
import { PlanNotesSchema } from "./goal-plan.ts";
import type { GoalPlan, GoalPlanContent, PlanNotes } from "./goal-plan.ts";
import type { GoalPlans } from "./goal-plans.ts";

export const unknownGoalPlanMessage = `No Goal Plan has this id, so nothing changed. Call ${goalPlanToolName} with op list and use a goalPlanId that it returns.`;

export const goalNotInOwnersWordsMessage =
  "Nothing changed. goal must be words that the Owner wrote: copy the part of their message or Profile fact that names the goal, and change nothing in it.";

export const incompletePlanMessage =
  "Nothing changed. start needs goal, why, doneWhen, nextStep, and billyCan.";

export const nothingToChangeMessage =
  "Nothing changed. change needs at least one of goal, why, doneWhen, nextStep, billyCan, routineIds, webSearch, stopHelp, and startHelpAgain.";

export const unknownRoutineForGoalMessage = `Nothing changed. One of the routineIds is not a Routine. Call ${routinesToolName} with op list and use its ids.`;

interface TargetServices {
  readonly goalPlans: GoalPlans["Service"];
  readonly routines: Pick<Routines["Service"], "byId">;
}

export type GoalPlanTarget =
  | { readonly op: "list" }
  | {
      readonly op: "start";
      readonly goal: string;
      readonly notes: PlanNotes;
      readonly routineIds: readonly string[];
    }
  | {
      readonly op: "edit";
      readonly plan: GoalPlan;
      readonly change: GoalPlanChange;
      readonly content: Partial<GoalPlanContent>;
      readonly writesNotes: boolean;
    };

export const failed = (message: string) =>
  Effect.fail(new ToolFailed({ message }));

const decodeNotes = Schema.decodeUnknownOption(PlanNotesSchema);

const changedHelpRulesOf = (
  { helpRules }: GoalPlan,
  { stopHelp, startHelpAgain }: GoalPlanCall,
  now: DateTime.Utc
) =>
  stopHelp === undefined && startHelpAgain === undefined
    ? {}
    : {
        helpRules: helpRulesAfter(
          helpRules,
          { stopHelp, startHelpAgain },
          DateTime.formatIso(now)
        ),
      };

const changedFieldsOf = ({
  goal,
  why,
  doneWhen,
  nextStep,
  billyCan,
  routineIds,
  webSearch,
}: GoalPlanCall): Partial<GoalPlanContent> => ({
  ...(goal === undefined ? {} : { goal: goal.trim() }),
  ...(why === undefined ? {} : { why }),
  ...(doneWhen === undefined ? {} : { doneWhen }),
  ...(nextStep === undefined ? {} : { nextStep }),
  ...(billyCan === undefined ? {} : { billyCan }),
  ...(routineIds === undefined ? {} : { routineIds }),
  ...(webSearch === undefined ? {} : { webSearch }),
});

const checkGoal = Effect.fnUntraced(function* checkGoal(
  { goalPlans }: TargetServices,
  { goal }: GoalPlanCall
) {
  if (goal !== undefined && !(yield* goalPlans.isInOwnersWords(goal.trim()))) {
    return yield* failed(goalNotInOwnersWordsMessage);
  }
});

const checkRoutines = Effect.fnUntraced(function* checkRoutines(
  { routines }: TargetServices,
  { routineIds = [] }: GoalPlanCall
) {
  const found = yield* Effect.forEach(routineIds, (routineId) =>
    routines.byId(routineId)
  );
  if (found.some(Option.isNone)) {
    return yield* failed(unknownRoutineForGoalMessage);
  }
});

const planOf = Effect.fnUntraced(function* planOf(
  { goalPlans }: TargetServices,
  { goalPlanId }: GoalPlanCall
) {
  const plan =
    goalPlanId === undefined
      ? Option.none<GoalPlan>()
      : yield* goalPlans.byId(goalPlanId);
  return Option.isNone(plan)
    ? yield* failed(unknownGoalPlanMessage)
    : plan.value;
});

const editOf = (
  plan: GoalPlan,
  call: GoalPlanCall,
  now: DateTime.Utc
): Effect.Effect<GoalPlanTarget, ToolFailed> => {
  const edit = (change: GoalPlanChange, content: Partial<GoalPlanContent>) =>
    Effect.succeed<GoalPlanTarget>({
      op: "edit",
      plan,
      change,
      content,
      writesNotes: false,
    });
  switch (call.op) {
    case "change": {
      const content = {
        ...changedFieldsOf(call),
        ...changedHelpRulesOf(plan, call, now),
      };
      const {
        goal: _goal,
        routineIds: _routineIds,
        webSearch: _webSearch,
        helpRules: _helpRules,
        ...notes
      } = content;
      return Object.keys(content).length === 0
        ? failed(nothingToChangeMessage)
        : Effect.succeed<GoalPlanTarget>({
            op: "edit",
            plan,
            change: "changed",
            content,
            writesNotes: Object.keys(notes).length > 0,
          });
    }
    case "pause": {
      return edit("paused", { state: "paused" });
    }
    case "continue": {
      return edit("continued", { state: "active" });
    }
    default: {
      const endReason = call.reason ?? "stopped";
      return edit(endReason, { state: "ended", endReason });
    }
  }
};

export const targetOfCall = Effect.fnUntraced(function* targetOfCall(
  services: TargetServices,
  call: GoalPlanCall
) {
  if (call.op === "list") {
    return { op: "list" } satisfies GoalPlanTarget;
  }
  yield* checkGoal(services, call);
  yield* checkRoutines(services, call);
  if (call.op !== "start") {
    return yield* editOf(
      yield* planOf(services, call),
      call,
      yield* DateTime.now
    );
  }
  const notes = decodeNotes(call);
  if (call.goal === undefined || Option.isNone(notes)) {
    return yield* failed(incompletePlanMessage);
  }
  return {
    op: "start",
    goal: call.goal.trim(),
    notes: notes.value,
    routineIds: call.routineIds ?? [],
  } satisfies GoalPlanTarget;
});
