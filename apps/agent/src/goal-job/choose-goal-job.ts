import { DateTime, Effect, Option } from "effect";

import { goalJobKinds } from "../goal-lesson/goal-lesson-values.ts";
import type { GoalJobKind } from "../goal-lesson/goal-lesson-values.ts";
import { openHelpKindsOf } from "../goal-lesson/goal-lesson.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { mayUseWebSearch } from "../goal-plan/goal-web-search.ts";
import { researchNoteText } from "../goal-plan/research-note-text.ts";
import { selfStartedBudgetToday } from "../personal-agent/self-started-budget.ts";
import { goalBackOffOf } from "../quiet-look/goal-back-off.ts";
import { isShownAsEarlierHelp } from "../quiet-look/goal-help.ts";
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
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
import { researchPickInstructions } from "./goal-job-instructions.ts";
import {
  decodeResearchPickAnswer,
  encodeGoalJobRequest,
  encodeResearchPickRequest,
} from "./goal-job-request.ts";
import type { NewGoalJob } from "./goal-job-rows.ts";
import { privateWordsIn } from "./private-query-words.ts";

export interface GoalJobChoice {
  readonly kind: GoalJobKind;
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

export type GoalJobBar = Extract<WakeReason, "budget" | "daily_limit">;

export const goalJobBarToday = Effect.fnUntraced(function* goalJobBarToday(
  run: QuietLookRun,
  { now, timeZone }: LookSources
) {
  const looks = yield* QuietLooks;
  if (yield* looks.startedJobSince(startOfLocalDay(now, timeZone))) {
    return Option.some<GoalJobBar>("daily_limit");
  }
  return (yield* hasBudgetForJob(run))
    ? Option.none<GoalJobBar>()
    : Option.some<GoalJobBar>("budget");
});

const goalWithResearch = (id: string, plan: GoalPlan) => ({
  ...goalForModel(id, plan),
  ...(plan.research === undefined
    ? {}
    : { research: researchNoteText[plan.research.note] }),
});

export const openJobKindsOf = (
  plan: GoalPlan,
  { helps, now }: Pick<LookSources, "helps" | "now">
): readonly GoalJobKind[] => {
  const open = openHelpKindsOf(plan, { helps, now });
  return goalJobKinds.filter(
    (kind) =>
      open.includes(kind) &&
      (kind === "research" || plan.webSearch !== "ask_first")
  );
};

const mayBeWorkedOn = (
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

export const couldHaveGoalJob = (
  plan: GoalPlan,
  sources: LookSources,
  news: readonly LookNews[]
) =>
  mayBeWorkedOn(plan, trustedNewsOf(news, plan)) &&
  openJobKindsOf(plan, sources).length > 0;

export const isKeptFromJobsByTrust = (
  plan: GoalPlan,
  sources: LookSources,
  news: readonly LookNews[]
) =>
  plan.notesTrustLevel === "untrusted" &&
  couldHaveGoalJob({ ...plan, notesTrustLevel: "owner" }, sources, news);

const planTextOf = ({ goal, why, doneWhen, nextStep, billyCan }: GoalPlan) =>
  [goal, why, doneWhen, nextStep, billyCan].join("\n");

interface JobPick {
  readonly kind: GoalJobKind;
  readonly privateWords: readonly string[];
}

const newJobFor = (
  plan: GoalPlan,
  { helps, now, timeZone }: LookSources,
  { kind, privateWords }: JobPick
): NewGoalJob => {
  const earlier = helpsOfGoal(helps, plan);
  const shown = earlier.filter(isShownAsEarlierHelp);
  const zone = DateTime.zoneToString(timeZone);
  return {
    goalPlanId: plan.goalPlanId,
    goal: plan.goal,
    work: {
      kind,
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
  const goals = plans.filter(
    (plan) =>
      mayBeWorkedOn(plan, trustedNewsOf(news, plan)) &&
      openJobKindsOf(plan, sources).length > 0
  );
  if (goals.length === 0) {
    return Option.none<GoalJobChoice>();
  }
  const answer = yield* askWithoutTools(
    run,
    researchPickInstructions,
    encodeResearchPickRequest({
      now: localTimeOf(now, timeZone),
      goals: goals.map((plan, index) => ({
        ...goalWithResearch(goalIdOf(index), plan),
        mayGet: openJobKindsOf(plan, sources),
      })),
      news: goals.flatMap((plan, index) =>
        trustedNewsOf(news, plan).map(({ text }) => ({
          goal: goalIdOf(index),
          text,
        }))
      ),
      earlierHelp: goals.flatMap((plan, index) =>
        helpsOfGoal(helps, plan)
          .filter(isShownAsEarlierHelp)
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
  const { goal, help, privateWords } = answer.value;
  const kind = help ?? "research";
  const plan = goals.find((_plan, index) => goalIdOf(index) === goal);
  return plan === undefined || !openJobKindsOf(plan, sources).includes(kind)
    ? Option.none<GoalJobChoice>()
    : Option.some<GoalJobChoice>({
        kind,
        plan,
        news: trustedNewsOf(news, plan),
        job: newJobFor(plan, sources, { kind, privateWords }),
      });
});

export const mayStartGoalJob = Effect.fnUntraced(function* mayStartGoalJob(
  run: QuietLookRun,
  rule: GoalPlan["webSearch"]
) {
  return mayUseWebSearch(rule) && (yield* hasBudgetForJob(run));
});
