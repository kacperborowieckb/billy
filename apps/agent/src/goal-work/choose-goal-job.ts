import { Effect, Option } from "effect";

import { goalJobKinds } from "../goal-lesson/goal-lesson-values.ts";
import type { GoalJobKind } from "../goal-lesson/goal-lesson-values.ts";
import { openHelpKindsOf } from "../goal-lesson/goal-lesson.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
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
import { localTimeOf } from "../time/local-time.ts";
import { goalChoiceInstructions } from "./goal-choice-instructions.ts";
import {
  decodeGoalChoiceAnswer,
  encodeGoalChoiceRequest,
} from "./goal-choice-request.ts";
import type { JobForGoal } from "./goal-choice-request.ts";
import { oldestJobFirst } from "./goal-jobs.ts";
import { runsSinceChange, workLineOf } from "./goal-runs.ts";
import type { GoalWork } from "./goal-work.ts";
import { privateWordsIn } from "./private-query-words.ts";

export interface GoalJobChoice {
  readonly plan: GoalPlan;
  readonly news: readonly LookNews[];
  readonly work: GoalWork;
}

type JobKindSources = Pick<LookSources, "helps" | "now" | "webSearchIsOn">;

export const openJobKindsOf = (
  plan: GoalPlan,
  { helps, now, webSearchIsOn }: JobKindSources
): readonly GoalJobKind[] => {
  const open = openHelpKindsOf(plan, { helps, now });
  return goalJobKinds.filter(
    (kind) =>
      open.includes(kind) &&
      (kind === "research" ? webSearchIsOn : plan.webSearch !== "ask_first")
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

const wouldGetAJob = (
  plan: GoalPlan,
  sources: LookSources,
  news: readonly LookNews[]
) =>
  mayBeWorkedOn(plan, trustedNewsOf(news, plan)) &&
  openJobKindsOf(plan, sources).length > 0;

export const hasRunningJob = (
  { goalPlanId }: GoalPlan,
  { jobsByGoal }: Pick<LookSources, "jobsByGoal">
) => jobsByGoal.get(goalPlanId)?.isRunning === true;

export type KeptFromJobs = "already_running" | "not_trusted";

export const reasonForNoJob = (
  plan: GoalPlan,
  sources: LookSources,
  news: readonly LookNews[]
): KeptFromJobs | undefined => {
  if (!wouldGetAJob({ ...plan, notesTrustLevel: "owner" }, sources, news)) {
    return;
  }
  if (hasRunningJob(plan, sources)) {
    return "already_running";
  }
  return plan.notesTrustLevel === "untrusted" ? "not_trusted" : undefined;
};

const planTextOf = ({ goal, why, doneWhen, nextStep, billyCan }: GoalPlan) =>
  [goal, why, doneWhen, nextStep, billyCan].join("\n");

const requestFor = (
  goals: readonly GoalPlan[],
  sources: LookSources,
  news: readonly LookNews[]
) => {
  const { helps, runs, now, timeZone } = sources;
  return encodeGoalChoiceRequest({
    now: localTimeOf(now, timeZone),
    goals: goals.map((plan, index) => {
      const earlierWork = runsSinceChange(plan, runs).map(workLineOf);
      return {
        ...goalForModel(goalIdOf(index), plan),
        mayGet: openJobKindsOf(plan, sources),
        ...(earlierWork.length === 0 ? {} : { earlierWork }),
      };
    }),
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
  });
};

const workFor = (
  plan: GoalPlan,
  { helps }: LookSources,
  { help: kind, privateWords }: JobForGoal
): GoalWork => ({
  kind,
  doneWhen: plan.doneWhen,
  privateWords: privateWordsIn(
    privateWords,
    [
      planTextOf(plan),
      ...helpsOfGoal(helps, plan)
        .filter(isShownAsEarlierHelp)
        .map(({ text }) => text),
    ].join("\n")
  ),
});

export const chooseGoalJob = Effect.fnUntraced(function* chooseGoalJob(
  run: QuietLookRun,
  sources: LookSources,
  news: readonly LookNews[]
) {
  const goals = oldestJobFirst(
    sources.plans.filter(
      (plan) =>
        wouldGetAJob(plan, sources, news) && !hasRunningJob(plan, sources)
    ),
    sources.jobsByGoal
  );
  if (goals.length === 0) {
    return Option.none<GoalJobChoice>();
  }
  const { jobs } = yield* askWithoutTools(
    run,
    goalChoiceInstructions,
    requestFor(goals, sources, news)
  ).pipe(
    Effect.flatMap((text) => Effect.option(decodeGoalChoiceAnswer(text))),
    Effect.map(Option.getOrElse(() => ({ jobs: [] })))
  );
  const choices = goals.flatMap((plan, index): readonly GoalJobChoice[] => {
    const job = jobs.find(
      ({ goal, help }) =>
        goal === goalIdOf(index) && openJobKindsOf(plan, sources).includes(help)
    );
    return job === undefined
      ? []
      : [
          {
            plan,
            news: trustedNewsOf(news, plan),
            work: workFor(plan, sources, job),
          },
        ];
  });
  return Option.fromNullishOr(choices[0]);
});
