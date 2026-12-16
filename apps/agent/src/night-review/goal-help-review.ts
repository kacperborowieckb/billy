import { Array as Arr, Data, DateTime, Effect, Option, Schema } from "effect";

import { selfStartedKinds } from "../goal-lesson/goal-lesson-values.ts";
import { openHelpKindsOf } from "../goal-lesson/goal-lesson.ts";
import { stopHelpOfKinds } from "../goal-lesson/stop-help.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import { goalHelpCursorOf } from "./goal-help-cursor.ts";
import { goalHelpInputOf } from "./goal-help-review-input.ts";
import type { ReviewedHelp } from "./goal-help-review-input.ts";
import { goalHelpReviewInstructions } from "./goal-help-review-instructions.ts";
import { GoalHelpReviewRequestSchema } from "./goal-help-review-request.ts";
import { labelOfAnswer } from "./outcome-review-answer.ts";
import type { NightReviewRun, ReviewRange } from "./review-step.ts";

const encodeRequest = Schema.encodeSync(
  Schema.fromJsonString(GoalHelpReviewRequestSchema)
);

class NoHelpLabelInAnswers extends Data.TaggedError("NoHelpLabelInAnswers")<
  Record<never, never>
> {}

const stopLearnedKinds = Effect.fnUntraced(function* stopLearnedKinds(
  goalPlanIds: ReadonlySet<string>
) {
  const { database } = yield* AgentStorage;
  const plans = yield* (yield* GoalPlans).list;
  const helps = yield* (yield* GoalHelps).all;
  const now = yield* DateTime.now;
  for (const plan of plans) {
    if (goalPlanIds.has(plan.goalPlanId)) {
      const open = openHelpKindsOf(plan, { helps, now });
      yield* stopHelpOfKinds(
        database,
        plan.goalPlanId,
        selfStartedKinds.filter((kind) => !open.includes(kind))
      );
    }
  }
});

const recordLabels = Effect.fnUntraced(function* recordLabels(
  reviewedHelps: Arr.NonEmptyReadonlyArray<ReviewedHelp>,
  answers: Arr.NonEmptyReadonlyArray<string>
) {
  const helps = yield* GoalHelps;
  const labels = yield* Effect.forEach(
    Arr.zip(reviewedHelps, answers),
    ([{ reviewed }, answer]) => labelOfAnswer(answer, reviewed.id)
  );
  const dropped = labels.filter(Option.isNone).length;
  if (dropped === labels.length) {
    return yield* new NoHelpLabelInAnswers();
  }
  const changes: Record<string, number> = {};
  for (const [{ help }, answered] of Arr.zip(reviewedHelps, labels)) {
    const label = Option.getOrElse(answered, () => "unclear" as const);
    yield* helps.recordLabel(help.helpId, label);
    changes[label] = (changes[label] ?? 0) + 1;
  }
  yield* stopLearnedKinds(
    new Set(reviewedHelps.map(({ help }) => help.goalPlanId))
  );
  return { changes, dropped };
});

const nextGoalHelpBatch = Effect.fnUntraced(function* nextGoalHelpBatch(
  { behavior, schedule }: NightReviewRun,
  { cursor, through }: ReviewRange
) {
  const reviewedHelps = yield* goalHelpInputOf({
    range: {
      after: goalHelpCursorOf(cursor),
      through: through === undefined ? undefined : goalHelpCursorOf(through),
    },
    timeZone: schedule.repeat?.timeZone ?? DateTime.zoneMakeOffset(0),
    tokenLimit: behavior.compactionHistoryTokenLimit,
    nextOwnerMessageLimit: behavior.sideSessionRecentChatMessages,
  });
  if (!Arr.isReadonlyArrayNonEmpty(reviewedHelps)) {
    return Option.none();
  }
  const { windowEndsAt, helpId } = Arr.lastNonEmpty(reviewedHelps).help;
  return Option.some({
    end: { windowEndsAt, helpId },
    inputs: reviewedHelps.length,
    system: goalHelpReviewInstructions,
    requests: Arr.map(reviewedHelps, ({ reviewed }) =>
      encodeRequest({ help: reviewed })
    ),
    apply: (answers: Arr.NonEmptyReadonlyArray<string>) =>
      recordLabels(reviewedHelps, answers),
  });
});

export const goalHelpReview = {
  name: "goal_help",
  task: "outcome_review",
  nextBatch: nextGoalHelpBatch,
} as const;
