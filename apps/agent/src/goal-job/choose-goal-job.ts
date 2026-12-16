import { DateTime, Effect, Option } from "effect";

import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { mayUseWebSearch } from "../goal-plan/goal-web-search.ts";
import { researchNoteText } from "../goal-plan/research-note-text.ts";
import { selfStartedBudgetToday } from "../personal-agent/self-started-budget.ts";
import { goalBackOffOf } from "../quiet-look/goal-back-off.ts";
import type { GoalHelp } from "../quiet-look/goal-help.ts";
import { askWithoutTools } from "../quiet-look/look-model.ts";
import type { QuietLookRun } from "../quiet-look/look-model.ts";
import type { LookNews, LookSources } from "../quiet-look/look-news.ts";
import {
  earlierHelpForModel,
  goalForModel,
  goalIdOf,
} from "../quiet-look/look-request.ts";
import { helpsOfGoal } from "../quiet-look/look-sources.ts";
import { QuietLooks } from "../quiet-look/quiet-looks.ts";
import { localTimeOf } from "../time/local-time.ts";
import { startOfLocalDay } from "../time/start-of-local-day.ts";
import { researchPickInstructions } from "./goal-job-instructions.ts";
import {
  decodeResearchPickAnswer,
  encodeGoalJobRequest,
  encodeResearchPickRequest,
} from "./goal-job-request.ts";
import type { NewGoalJob } from "./goal-job-rows.ts";
import { privateWordsIn } from "./private-query-words.ts";

export interface GoalJobChoice {
  readonly plan: GoalPlan;
  readonly news: readonly LookNews[];
  readonly job: NewGoalJob;
}

const hasBudgetForJob = ({ behavior }: QuietLookRun) =>
  selfStartedBudgetToday(behavior).pipe(
    Effect.map(
      ({ budgetUsd, spentUsd }) =>
        budgetUsd - spentUsd >= behavior.goalJobCostCapUsd
    )
  );

export const mayStartGoalJobToday = Effect.fnUntraced(
  function* mayStartGoalJobToday(
    run: QuietLookRun,
    { now, timeZone }: LookSources
  ) {
    const looks = yield* QuietLooks;
    return (
      !(yield* looks.startedJobSince(startOfLocalDay(now, timeZone))) &&
      (yield* hasBudgetForJob(run))
    );
  }
);

const goalWithResearch = (id: string, plan: GoalPlan) => ({
  ...goalForModel(id, plan),
  ...(plan.research === undefined
    ? {}
    : { research: researchNoteText[plan.research.note] }),
});

const isShownHelp = ({ kind }: GoalHelp) =>
  kind === "result" || kind === "question";

const mayBeResearched = (
  { webSearch, notesTrustLevel }: GoalPlan,
  newsOfGoal: readonly LookNews[]
) =>
  notesTrustLevel === "owner" &&
  newsOfGoal.length > 0 &&
  webSearch !== "refused" &&
  webSearch !== "asked";

const trustedNewsOf = (
  news: readonly LookNews[],
  { goalPlanId }: Pick<GoalPlan, "goalPlanId">
) =>
  news.filter(
    (entry) => entry.goalPlanId === goalPlanId && entry.trustLevel === "owner"
  );

const planTextOf = ({ goal, why, doneWhen, nextStep, billyCan }: GoalPlan) =>
  [goal, why, doneWhen, nextStep, billyCan].join("\n");

const newJobFor = (
  plan: GoalPlan,
  { helps, now, timeZone }: LookSources,
  privateWords: readonly string[]
): NewGoalJob => {
  const earlier = helpsOfGoal(helps, plan);
  const shown = earlier.filter(isShownHelp);
  const zone = DateTime.zoneToString(timeZone);
  return {
    goalPlanId: plan.goalPlanId,
    goal: plan.goal,
    work: {
      request: encodeGoalJobRequest({
        now: localTimeOf(now, timeZone),
        timeZone: zone,
        goal: goalWithResearch(goalIdOf(0), plan),
        earlierHelp: shown.map(earlierHelpForModel),
        smallerTry: goalBackOffOf(earlier)._tag === "QuietUntil",
      }),
      privateWords: privateWordsIn(
        privateWords,
        [planTextOf(plan), ...shown.map(({ text }) => text)].join("\n")
      ),
      hiddenHelp: shown
        .filter(({ trustLevel }) => trustLevel === "untrusted")
        .map(({ text }) => text),
      timeZone: zone,
    },
  };
};

export const chooseGoalJob = Effect.fnUntraced(function* chooseGoalJob(
  run: QuietLookRun,
  sources: LookSources,
  news: readonly LookNews[]
) {
  const { plans, helps, now, timeZone } = sources;
  const goals = plans.filter((plan) =>
    mayBeResearched(plan, trustedNewsOf(news, plan))
  );
  if (goals.length === 0) {
    return Option.none<GoalJobChoice>();
  }
  const answer = yield* askWithoutTools(
    run,
    researchPickInstructions,
    encodeResearchPickRequest({
      now: localTimeOf(now, timeZone),
      goals: goals.map((plan, index) =>
        goalWithResearch(goalIdOf(index), plan)
      ),
      news: goals.flatMap((plan, index) =>
        trustedNewsOf(news, plan).map(({ text }) => ({
          goal: goalIdOf(index),
          text,
        }))
      ),
      earlierHelp: goals.flatMap((plan, index) =>
        helpsOfGoal(helps, plan)
          .filter(isShownHelp)
          .map((help) => ({
            goal: goalIdOf(index),
            ...earlierHelpForModel(help),
          }))
      ),
    })
  ).pipe(
    Effect.flatMap((text) => Effect.option(decodeResearchPickAnswer(text)))
  );
  if (Option.isNone(answer)) {
    return Option.none<GoalJobChoice>();
  }
  const { goal, privateWords } = answer.value;
  const plan = goals.find((_plan, index) => goalIdOf(index) === goal);
  return plan === undefined
    ? Option.none<GoalJobChoice>()
    : Option.some<GoalJobChoice>({
        plan,
        news: trustedNewsOf(news, plan),
        job: newJobFor(plan, sources, privateWords),
      });
});

export const mayStartGoalJob = Effect.fnUntraced(function* mayStartGoalJob(
  run: QuietLookRun,
  rule: GoalPlan["webSearch"]
) {
  return mayUseWebSearch(rule) && (yield* hasBudgetForJob(run));
});
