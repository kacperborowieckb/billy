import type { ModelMessage } from "ai";
import { Clock, Effect, Option } from "effect";

import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import { turnTrustGiven } from "../approval/turn-trust.ts";
import { recordIdsReadByScripts } from "../code-mode/script-run-reads.ts";
import {
  chooseGoalJob,
  goalJobBarToday,
  mayStartGoalJob,
} from "../goal-job/choose-goal-job.ts";
import { isStoppedByOwner } from "../goal-lesson/help-rule.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { mayUseWebSearch } from "../goal-plan/goal-web-search.ts";
import { closingObjectOf } from "../model-gateway/closing-object.ts";
import { unmarkUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import { agentToolServices } from "../personal-agent/agent-tool-services.ts";
import { identityWithoutOffer } from "../personal-agent/owner-identity.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { noteIdsOf } from "../personal-agent/tool-steps.ts";
import { ownerContextOf } from "../personal-agent/turn-session.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { localTimeOf } from "../time/local-time.ts";
import { goalBackOffOf } from "./goal-back-off.ts";
import { isShownAsEarlierHelp } from "./goal-help.ts";
import type { GoalHelp, NewGoalHelp } from "./goal-help.ts";
import {
  decodeRepeatAnswer,
  decodeTopicAnswer,
  decodeWeighAnswer,
  decodeWorkAnswer,
} from "./look-answer.ts";
import type { WorkAnswer } from "./look-answer.ts";
import { lookedGoalsOf } from "./look-goals.ts";
import {
  repeatInstructions,
  topicInstructions,
  weighInstructions,
  workInstructions,
} from "./look-instructions.ts";
import { askModel, askWithoutTools } from "./look-model.ts";
import type { QuietLookRun } from "./look-model.ts";
import { lookNewsOf, planSubjectOf } from "./look-news.ts";
import type { LookNews, LookSources } from "./look-news.ts";
import type { FinishedLook, LookOutcome, PlanUpdate } from "./look-outcome.ts";
import {
  encodeRepeatRequest,
  encodeWeighRequest,
  encodeWorkRequest,
} from "./look-request-schema.ts";
import type { WebSearchAccess } from "./look-request-schema.ts";
import {
  earlierHelpForModel,
  goalForModel,
  goalIdOf,
  newsForModel,
} from "./look-request.ts";
import { helpsOfGoal, lookSourcesOf } from "./look-sources.ts";
import { lookToolHost, lookToolsOf } from "./look-tools.ts";
import type { LookSubject } from "./quiet-looks.ts";
import { toldBefore } from "./told-before.ts";

interface PickedGoal {
  readonly sources: LookSources;
  readonly plan: GoalPlan;
  readonly news: readonly LookNews[];
}

const newsIdOf = (index: number) => `n${index + 1}`;

const pickGoal = Effect.fnUntraced(function* pickGoal(
  run: QuietLookRun,
  sources: LookSources,
  news: readonly LookNews[]
) {
  const { plans, now, timeZone } = sources;
  const goalIds = new Map(
    plans.map(({ goalPlanId }, index) => [goalPlanId, goalIdOf(index)])
  );
  const answer = yield* askWithoutTools(
    run,
    weighInstructions,
    encodeWeighRequest({
      now: localTimeOf(now, timeZone),
      goals: plans.map((plan, index) => goalForModel(goalIdOf(index), plan)),
      news: news.map((entry, index) =>
        newsForModel(
          newsIdOf(index),
          entry,
          entry.goalPlanId === undefined
            ? undefined
            : goalIds.get(entry.goalPlanId)
        )
      ),
    })
  ).pipe(Effect.flatMap(decodeWeighAnswer));
  const plan = plans.find((_plan, index) => goalIdOf(index) === answer.goal);
  return plan === undefined
    ? Option.none<PickedGoal>()
    : Option.some<PickedGoal>({
        sources,
        plan,
        news: news.filter(
          ({ goalPlanId }, index) =>
            goalPlanId === plan.goalPlanId ||
            (goalPlanId === undefined && answer.news.includes(newsIdOf(index)))
        ),
      });
});

const webSearchRuleOf = Effect.fnUntraced(function* webSearchRuleOf(
  run: QuietLookRun,
  { goalPlans }: OwnerMessageToolServices,
  plan: GoalPlan
) {
  if (plan.webSearch !== undefined) {
    return plan.webSearch;
  }
  const answer = yield* askWithoutTools(run, topicInstructions, plan.goal).pipe(
    Effect.flatMap((text) => Effect.option(decodeTopicAnswer(text)))
  );
  if (Option.isNone(answer)) {
    return;
  }
  const rule = answer.value.topic === "other" ? "open" : "ask_first";
  yield* goalPlans.recordWebSearchRule(plan, rule);
  return rule;
});

const startsWithOutsideText = ({ plan, news }: PickedGoal) =>
  plan.notesTrustLevel === "untrusted" ||
  news.some(({ trustLevel }) => trustLevel === "untrusted");

const ownAccountsOf = (news: readonly LookNews[]) =>
  news.flatMap(({ ownAccount }) => ownAccount ?? []);

const accessOf = (
  rule: GoalPlan["webSearch"],
  picked: PickedGoal
): WebSearchAccess => {
  if (mayUseWebSearch(rule)) {
    return startsWithOutsideText(picked) ? "not_allowed" : "allowed";
  }
  return rule === "ask_first" ? "ask_first" : "not_allowed";
};

const webSearchQuestionOf = ({ goal }: GoalPlan) =>
  `To help with your goal ${targetTitle(goal)}, I want to search the web. I ask this once for this goal. Is that OK?`;

const webSearchHelpOf = (
  { event }: QuietLookRun,
  plan: GoalPlan,
  sourceIds: readonly string[]
): NewGoalHelp => ({
  goalPlanId: plan.goalPlanId,
  lookEventId: event.eventId,
  sourceIds,
  kind: "web_search",
  text: webSearchQuestionOf(plan),
  trustLevel: "owner",
  urgent: false,
});

interface WorkDone {
  readonly answer: WorkAnswer;
  readonly access: WebSearchAccess;
  readonly earlier: readonly GoalHelp[];
  readonly trustLevel: TrustLevel;
  readonly sourceIds: readonly string[];
}

const helpOf = (
  run: QuietLookRun,
  plan: GoalPlan,
  { answer, access, earlier, trustLevel, sourceIds }: WorkDone
): NewGoalHelp | undefined => {
  if (!("text" in answer)) {
    return answer.outcome === "needs_web_search" && access === "ask_first"
      ? webSearchHelpOf(run, plan, sourceIds)
      : undefined;
  }
  if (
    toldBefore(earlier, {
      text: answer.text,
      ...(answer.outcome === "result" ? { result: answer.result } : {}),
    })
  ) {
    return;
  }
  return {
    goalPlanId: plan.goalPlanId,
    lookEventId: run.event.eventId,
    sourceIds,
    kind: answer.outcome,
    text: unmarkUntrustedContent(answer.text),
    ...(answer.outcome === "result"
      ? { result: unmarkUntrustedContent(answer.result) }
      : {}),
    trustLevel,
    urgent: answer.urgent,
  };
};

const planUpdateOf = (
  { nextStep, billyCan }: WorkAnswer,
  trustLevel: TrustLevel
): PlanUpdate =>
  trustLevel === "untrusted"
    ? {}
    : {
        ...(nextStep === undefined ? {} : { nextStep }),
        ...(billyCan === undefined ? {} : { billyCan }),
      };

const repeatsHiddenHelp = Effect.fnUntraced(function* repeatsHiddenHelp(
  run: QuietLookRun,
  earlier: readonly GoalHelp[],
  { kind, text, result }: NewGoalHelp
) {
  const hidden = earlier.filter(
    ({ toldAt, trustLevel }) =>
      toldAt !== undefined && trustLevel === "untrusted"
  );
  if (kind === "web_search" || hidden.length === 0) {
    return false;
  }
  const { repeats } = yield* askWithoutTools(
    { ...run, budgetCheck: "passed_at_start" },
    repeatInstructions,
    encodeRepeatRequest({
      help: { text, ...(result === undefined ? {} : { result }) },
      earlierHelp: hidden.map((help) => help.text),
    })
  ).pipe(Effect.flatMap(decodeRepeatAnswer));
  return repeats;
});

const workForGoal = Effect.fnUntraced(function* workForGoal(
  run: QuietLookRun,
  services: OwnerMessageToolServices,
  picked: PickedGoal
) {
  const {
    plan,
    news,
    sources: { helps, now, timeZone },
  } = picked;
  const { behavior, event } = run;
  const access = isStoppedByOwner(plan.helpRules, "research")
    ? "not_allowed"
    : accessOf(yield* webSearchRuleOf(run, services, plan), picked);
  const earlier = helpsOfGoal(helps, plan);
  const ownerContext = yield* ownerContextOf(behavior, {
    identity: yield* identityWithoutOffer,
    onboarding: [],
  });
  const messages: readonly ModelMessage[] = [
    ownerContext,
    {
      role: "user",
      content: encodeWorkRequest({
        now: localTimeOf(now, timeZone),
        goal: goalForModel(goalIdOf(0), plan),
        news: news.map((entry, index) =>
          newsForModel(newsIdOf(index), entry, undefined)
        ),
        earlierHelp: earlier
          .filter(isShownAsEarlierHelp)
          .map(earlierHelpForModel),
        webSearch: access,
        smallerTry: goalBackOffOf(earlier)._tag === "QuietUntil",
      }),
    },
  ];
  const trust = turnTrustGiven(
    {
      trustLevel: "owner",
      historyTrustLevel: "owner",
      requestSourceConnections: [],
      ownAccountsRead: ownAccountsOf(news),
      inputs: messages,
      turnContext: "",
    },
    []
  );
  const tools = lookToolsOf(services, {
    eventId: event.eventId,
    usesWeb: access === "allowed",
  });
  const deadlineAtMillis =
    (yield* Clock.currentTimeMillis) + behavior.turnTimeLimitMillis;
  const reply = yield* askModel(run, {
    system: workInstructions,
    messages,
    stepLimit: behavior.maxToolSteps,
    toolHost: lookToolHost({ tools, trust, deadlineAtMillis }),
    deadlineAtMillis,
  });
  const answer = yield* decodeWorkAnswer(closingObjectOf(reply.text));
  const holdsSecret = holdsOperatorSecret(services.redactor, answer);
  const done: WorkDone = {
    answer: holdsSecret ? { outcome: "silent" } : answer,
    access,
    earlier,
    trustLevel: trust.current(),
    sourceIds: [
      ...new Set([
        ...news.map(({ sourceId }) => sourceId),
        ...noteIdsOf(
          reply.steps.map(({ responseMessages }) => responseMessages)
        ),
        ...(yield* recordIdsReadByScripts(event.eventId)),
      ]),
    ],
  };
  const found = helpOf(run, plan, done);
  const help =
    found === undefined || (yield* repeatsHiddenHelp(run, earlier, found))
      ? undefined
      : found;
  return {
    result: help === undefined ? "silent" : "help",
    seen: news,
    lookedAt: plan,
    planUpdate: planUpdateOf(done.answer, done.trustLevel),
    ...(help === undefined ? {} : { help }),
  } satisfies LookOutcome;
});

const startGoalJob = Effect.fnUntraced(function* startGoalJob(
  run: QuietLookRun,
  services: OwnerMessageToolServices,
  { sources, news }: Omit<PickedGoal, "plan">
) {
  const choice = yield* chooseGoalJob(run, sources, news);
  if (Option.isNone(choice)) {
    return Option.none<LookOutcome>();
  }
  const { kind, plan, job, news: seen } = choice.value;
  const rule = yield* webSearchRuleOf(run, services, plan);
  if (rule === "ask_first" && kind === "research") {
    return Option.some<LookOutcome>({
      result: "help",
      seen,
      lookedAt: plan,
      help: webSearchHelpOf(run, plan, [plan.goalPlanId]),
    });
  }
  return (yield* mayStartGoalJob(run, rule))
    ? Option.some<LookOutcome>({
        result: "job_started",
        seen,
        lookedAt: plan,
        job,
      })
    : Option.none<LookOutcome>();
});

interface NewsOfLook extends Omit<PickedGoal, "plan"> {
  readonly mayStartJob: boolean;
}

const outcomeOfNews = Effect.fnUntraced(function* outcomeOfNews(
  run: QuietLookRun,
  services: OwnerMessageToolServices,
  { sources, news, mayStartJob }: NewsOfLook
) {
  if (news.length === 0) {
    return { result: "nothing_new", seen: [] } satisfies LookOutcome;
  }
  const started = mayStartJob
    ? yield* startGoalJob(run, services, { sources, news })
    : Option.none<LookOutcome>();
  if (Option.isSome(started)) {
    return started.value;
  }
  const picked = yield* pickGoal(run, sources, news);
  return Option.isNone(picked)
    ? ({ result: "silent", seen: news } satisfies LookOutcome)
    : yield* workForGoal(run, services, picked.value);
});

export const lookForHelp = Effect.fnUntraced(function* lookForHelp(
  run: QuietLookRun
) {
  const services = { ...(yield* agentToolServices), behavior: run.behavior };
  const sources = yield* lookSourcesOf(
    services,
    run.event.eventId,
    run.timeZone
  );
  const jobBar = yield* goalJobBarToday(run, sources);
  const mayStartJob = Option.isNone(jobBar);
  const news = lookNewsOf(sources, { mayStartJob });
  return {
    outcome: yield* outcomeOfNews(run, services, {
      sources,
      news,
      mayStartJob,
    }),
    goals: lookedGoalsOf(sources, news, jobBar),
  } satisfies FinishedLook;
});

export const subjectsSeen = (
  { seen }: LookOutcome,
  plan: GoalPlan | undefined
): readonly LookSubject[] => [
  ...seen,
  ...(plan === undefined ? [] : [planSubjectOf(plan)]),
];
