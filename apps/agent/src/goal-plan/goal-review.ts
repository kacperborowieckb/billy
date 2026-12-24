import { Array as Arr, Data, DateTime, Effect, Option, Schema } from "effect";

import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import { closingObjectOf } from "../model-gateway/closing-object.ts";
import type {
  NightReviewRun,
  ReviewRange,
} from "../night-review/review-step.ts";
import { ChangeUndos, nightReviewUndoCallId } from "../receipt/change-undos.ts";
import { Redactor } from "../tracing/redactor.ts";
import { stoppedContentOf } from "./goal-plan.ts";
import { GoalPlans } from "./goal-plans.ts";
import {
  decodeGoalReviewAnswer,
  decodeProposedPlan,
  decodeReachedGoal,
  decodeSameGoal,
} from "./goal-review-answer.ts";
import type {
  ProposedPlan,
  ReachedGoal,
  SameGoal,
} from "./goal-review-answer.ts";
import { goalInputOf } from "./goal-review-input.ts";
import type { GoalInput, GoalsInReview } from "./goal-review-input.ts";
import { goalReviewInstructions } from "./goal-review-instructions.ts";
import { GoalReviewRequestSchema } from "./goal-review-request.ts";
import { namesSameGoal } from "./same-goal.ts";

const encodeRequest = Schema.encodeSync(
  Schema.fromJsonString(GoalReviewRequestSchema)
);

interface GoalSource {
  readonly text: string;
  readonly eventId: string;
  readonly profileEntryIds: readonly string[];
}

const sourceOf = (
  { facts, messages }: GoalsInReview,
  id: string
): Option.Option<GoalSource> => {
  const fact = facts.get(id);
  if (fact !== undefined) {
    return Option.some({
      text: fact.text,
      eventId: fact.sourceEventId,
      profileEntryIds: [fact.entryId],
    });
  }
  const message = messages.get(id);
  return message === undefined
    ? Option.none()
    : Option.some({
        text: message.event.text,
        eventId: message.turnEventId,
        profileEntryIds: [],
      });
};

const linkFacts = Effect.fnUntraced(function* linkFacts(
  goalPlanId: string,
  { profileEntryIds }: GoalSource
) {
  const plans = yield* GoalPlans;
  for (const entryId of profileEntryIds) {
    yield* plans.linkProfileEntry(goalPlanId, entryId);
  }
});

type ProposedPlanResult = "started" | "already_planned" | "refused";

const startPlan = Effect.fnUntraced(function* startPlan(
  { event }: NightReviewRun,
  goals: GoalsInReview,
  { source: sourceId, goal: quoted, routine, ...notes }: ProposedPlan
): Effect.fn.Return<
  ProposedPlanResult,
  unknown,
  GoalPlans | Redactor | ChangeUndos
> {
  const plans = yield* GoalPlans;
  const undos = yield* ChangeUndos;
  const redactor = yield* Redactor;
  const goal = quoted.trim();
  const source = sourceOf(goals, sourceId);
  if (
    Option.isNone(source) ||
    !source.value.text.includes(goal) ||
    Object.values(notes).some((note) => holdsOperatorSecret(redactor, note)) ||
    holdsOperatorSecret(redactor, goal)
  ) {
    return "refused";
  }
  const planned = (yield* plans.list).find((plan) =>
    namesSameGoal(plan.goal, goal)
  );
  if (planned !== undefined) {
    yield* linkFacts(planned.goalPlanId, source.value);
    return "already_planned";
  }
  const linkedRoutine =
    routine === undefined ? routine : goals.routines.get(routine);
  const { plan, alreadyPlanned } = yield* plans.start({
    goal,
    notes,
    notesTrustLevel: "owner",
    routineIds: linkedRoutine === undefined ? [] : [linkedRoutine.routineId],
    profileEntryIds: source.value.profileEntryIds,
    sourceEventId: source.value.eventId,
    startedBy: "night_review",
    eventId: event.eventId,
  });
  if (alreadyPlanned) {
    return "already_planned";
  }
  yield* undos.record({
    eventId: plan.goalPlanId,
    toolCallId: nightReviewUndoCallId,
    inverse: {
      _tag: "RestoreGoalPlan",
      goalPlanId: plan.goalPlanId,
      version: plan.version,
      earlier: stoppedContentOf(plan),
    },
  });
  return "started";
});

const keepSameGoal = Effect.fnUntraced(function* keepSameGoal(
  goals: GoalsInReview,
  same: SameGoal
) {
  const source = sourceOf(goals, same.source);
  const plan = goals.plans.get(same.plan);
  if (Option.isNone(source) || plan === undefined) {
    return false;
  }
  yield* linkFacts(plan.goalPlanId, source.value);
  return true;
});

const askIfReached = Effect.fnUntraced(function* askIfReached(
  goals: GoalsInReview,
  reached: ReachedGoal
) {
  const { questions } = yield* GoalPlans;
  const plan = goals.plans.get(reached.plan);
  if (plan === undefined || plan.state !== "active") {
    return false;
  }
  const routineId = goals.routines.get(reached.evidence)?.routineId;
  const evidenceId =
    goals.messages.get(reached.evidence)?.event.eventId ??
    plan.routineIds.find((linked) => linked === routineId);
  return evidenceId === undefined
    ? false
    : yield* questions.open(plan.goalPlanId, evidenceId);
});

const decodedWith =
  <Entry>(decode: (listed: unknown) => Option.Option<Entry>) =>
  (listed: readonly unknown[] = []) => {
    const decoded = listed.flatMap((entry) => Option.toArray(decode(entry)));
    return { decoded, malformed: listed.length - decoded.length };
  };

const proposedPlansOf = decodedWith(decodeProposedPlan);

const sameGoalsOf = decodedWith(decodeSameGoal);

const reachedGoalsOf = decodedWith(decodeReachedGoal);

const countTrue = (results: readonly boolean[]) =>
  results.filter(Boolean).length;

class NoEntryAccepted extends Data.TaggedError("NoEntryAccepted") {}

const applyGoalAnswer = Effect.fnUntraced(function* applyGoalAnswer(
  run: NightReviewRun,
  { goals, start, end }: Pick<GoalInput, "goals" | "start" | "end">,
  text: string
) {
  const answer = yield* decodeGoalReviewAnswer(closingObjectOf(text));
  const same = sameGoalsOf(answer.sameGoals);
  const proposed = proposedPlansOf(answer.newPlans);
  const reached = reachedGoalsOf(answer.reached);
  const linked = yield* Effect.forEach(same.decoded, (entry) =>
    keepSameGoal(goals, entry)
  );
  const started = yield* Effect.forEach(proposed.decoded, (entry) =>
    startPlan(run, goals, entry)
  );
  const asked = yield* Effect.forEach(reached.decoded, (entry) =>
    askIfReached(goals, entry)
  );
  const countOf = (result: ProposedPlanResult) =>
    started.filter((other) => other === result).length;
  const refused = countOf("refused") + proposed.malformed;
  const used =
    started.length - countOf("refused") + countTrue([...linked, ...asked]);
  if (refused > 0 && used === 0) {
    return yield* new NoEntryAccepted();
  }
  const checked = [...linked, ...asked];
  return {
    changes: { plan: countOf("started"), question: countTrue(asked) },
    dropped:
      refused +
      countOf("already_planned") +
      checked.length -
      countTrue(checked) +
      same.malformed +
      reached.malformed,
    cursor:
      refused === 0
        ? { ...end }
        : { ...end, factsAddedThrough: start.factsAddedThrough },
  };
});

const nextGoalBatch = Effect.fnUntraced(function* nextGoalBatch(
  run: NightReviewRun,
  range: ReviewRange
) {
  const input = yield* goalInputOf(
    run.behavior,
    run.schedule.repeat?.timeZone ?? DateTime.zoneMakeOffset(0),
    range
  );
  const { request, inputs, end } = input;
  return inputs === 0
    ? Option.none()
    : Option.some({
        end: { ...end },
        inputs,
        system: goalReviewInstructions,
        requests: Arr.of(encodeRequest(request)),
        apply: ([answer]: Arr.NonEmptyReadonlyArray<string>) =>
          applyGoalAnswer(run, input, answer),
      });
});

export const goalReview = {
  name: "goals",
  task: "goal_planning",
  nextBatch: nextGoalBatch,
} as const;
