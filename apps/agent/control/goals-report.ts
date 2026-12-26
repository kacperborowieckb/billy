import { Data, Effect, Schema } from "effect";

import { OwnerListSchema } from "../src/edge/operator-contract.ts";
import { GoalsReportSchema } from "../src/goals-report/goals-report-schema.ts";
import type {
  GoalsReport,
  MessagesADay,
  RequestComparison,
  RequestWeek,
  SelfStartedCost,
  SelfStartedHelp,
  SelfStartedHelpCounts,
  SelfStartedWork,
  WaitingResult,
  WayToOwner,
} from "../src/goals-report/goals-report-schema.ts";
import { operatorGet } from "./operator-request.ts";

export class GoalsReportNotRead extends Data.TaggedError("GoalsReportNotRead")<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker did not give the goals report (${this.status}): ${this.detail}`;
  }
}

interface WorkerAccess {
  readonly workerUrl: string;
  readonly token: string;
}

const readBody = Effect.fnUntraced(function* readBody(
  request: WorkerAccess & {
    readonly path: string;
    readonly query: Readonly<Record<string, string>>;
  }
) {
  const response = yield* operatorGet(request);
  const body = yield* Effect.promise(() => response.text());
  return response.status === 200
    ? body
    : yield* new GoalsReportNotRead({ status: response.status, detail: body });
});

export const activeOwnerIds = Effect.fnUntraced(function* activeOwnerIds(
  access: WorkerAccess
) {
  const body = yield* readBody({
    ...access,
    path: "/operator/owners",
    query: {},
  });
  const { owners } = Schema.decodeUnknownSync(
    Schema.fromJsonString(OwnerListSchema)
  )(body);
  return owners.flatMap(({ ownerId, status }) =>
    status === "active" ? [ownerId] : []
  );
});

export const readGoalsReport = Effect.fnUntraced(function* readGoalsReport({
  ownerId,
  release,
  ...access
}: WorkerAccess & { readonly ownerId: string; readonly release: string }) {
  const body = yield* readBody({
    ...access,
    path: "/operator/goals-report",
    query: { ownerId, release },
  });
  return Schema.decodeUnknownSync(Schema.fromJsonString(GoalsReportSchema))(
    body
  );
});

const usd = (amount: number) => `$${amount.toFixed(3)}`;

const perWeek = (requests: number | null) =>
  requests === null ? "no full week yet" : requests.toFixed(2);

const renderWeek = ({
  week,
  from,
  to,
  ended,
  requests,
  answers,
}: RequestWeek) =>
  `  week ${week > 0 ? `+${week}` : week} (${from.slice(0, 16)} to ${to.slice(0, 16)} UTC): ${requests} requests, ${answers} answers to Billy, ${requests + answers} in all${ended ? "" : " (not ended)"}`;

const verdictOf = ({ result, dropPercent }: RequestComparison) => {
  switch (result) {
    case "met": {
      return `drop ${dropPercent}%: the 25% target is met`;
    }
    case "not_met": {
      return `drop ${dropPercent}%: the 25% target is not met`;
    }
    case "too_early": {
      return "no verdict: the 28 days after the release are not over";
    }
    case "baseline_incomplete": {
      return "no verdict: the two weeks before the release have no full record of requests";
    }
    default: {
      return result satisfies never;
    }
  }
};

const workNames: Readonly<Record<SelfStartedWork, string>> = {
  quiet_looks: "Quiet Looks",
  goal_jobs: "goal jobs",
  reminder_checks: "Reminder checks",
  goal_plans: "plans",
  briefs: "Brief",
  follow_ups_and_coaching: "follow-ups and coaching",
  night_review: "Night Review without plans",
};

const renderCost = (
  label: string,
  cost: Omit<SelfStartedCost["all"], "totalUsd">
) =>
  `  ${label}: ${usd(cost.averageUsdPerDay)} a day, highest ${usd(cost.highestUsdPerDay)}, ${cost.modelCalls} model calls, ${cost.inputTokens} input tokens (${cost.cachedInputTokens} cached), ${cost.outputTokens} output tokens`;

const renderHelp = (
  label: string,
  {
    told,
    used,
    usedPercent,
    useful,
    notUseful,
    unclear,
    notLabelled,
    ownMessages,
  }: SelfStartedHelpCounts
) =>
  `  ${label}: ${used} of ${told} used${usedPercent === null ? "" : ` (${usedPercent}%)`}, labels: ${useful} useful, ${notUseful} not useful, ${unclear} unclear, ${notLabelled} with no label yet; ${ownMessages} in a message of its own`;

const usedVerdicts: Readonly<Record<SelfStartedHelp["result"], string>> = {
  met: "the target is met: at least half was used",
  not_met: "the target is not met: less than half was used",
  too_early: "no verdict: the 28 days after the release are not over",
  no_results: "no verdict: Billy told no such help in these days",
};

const messageVerdicts: Readonly<Record<MessagesADay["result"], string>> = {
  met: "the target is met: not more messages a day than before",
  not_met: "the target is not met: more messages a day than before",
  too_early: "no verdict: the 28 days after the release are not over",
  baseline_incomplete:
    "no verdict: the two weeks before the release are not complete",
};

const wayTexts: Readonly<Record<WayToOwner, string>> = {
  brief: "waits for the next Brief",
  quiet_look: "the Brief is off, so it waits for a Quiet Look that may send",
  paused: "no way: the Owner paused all own work",
  muted: "no way: the Brief is off and the goal is muted",
  goal_not_active: "no way: the goal is paused or ended",
  dropped: "no way: it waited 7 days, so it was dropped",
  none: "no way: the Brief is off and there is no Quiet Look",
};

const renderWaitingResult = ({
  helpId,
  goalPlanId,
  readyAt,
  way,
}: WaitingResult) =>
  `  ${helpId} of goal ${goalPlanId}, ready ${readyAt.slice(0, 16)} UTC: ${wayTexts[way]}`;

export const renderGoalsReport = (
  ownerId: string,
  {
    release,
    readAt,
    firstOwnerMessageAt,
    weeks,
    comparison,
    goalMessages,
    helpInBriefs,
    waitingResults,
    selfStartedHelp,
    messagesADay,
    cost,
  }: GoalsReport
) =>
  [
    `Owner ${ownerId}, release ${release}, read ${readAt}`,
    `First Owner message: ${firstOwnerMessageAt ?? "none"}`,
    "Requests that the Owner started:",
    ...weeks.map(renderWeek),
    `  before ${perWeek(comparison.requestsPerWeekBefore)} a week, after ${perWeek(comparison.requestsPerWeekAfter)} a week, ${verdictOf(comparison)}`,
    "Goal messages of their own:",
    goalMessages.usefulPercent === null
      ? `  ${goalMessages.sent} sent, no label yet`
      : `  ${goalMessages.sent} sent, ${goalMessages.usefulPercent}% useful: ${goalMessages.useful} useful, ${goalMessages.notUseful} not useful, ${goalMessages.unclear} unclear, ${goalMessages.notLabelled} with no label yet`,
    "Finished results that the Owner did not get in one day:",
    ...(waitingResults.length === 0
      ? ["  none"]
      : waitingResults.map(renderWaitingResult)),
    "Goal Help in Briefs, and in the messages that replace a Brief that is off:",
    `  ${helpInBriefs.results} results, ${helpInBriefs.questions} questions, ${helpInBriefs.webSearchQuestions} Web Search questions, and ${helpInBriefs.suggestedWatches} suggested watches in ${helpInBriefs.briefs} messages: ${helpInBriefs.accepted} accepted, ${helpInBriefs.declined} declined, ${helpInBriefs.notAnswered} with no tap`,
    "Help that Billy started alone, told in a Brief or in its own message:",
    ...selfStartedHelp.byKind.map(({ kind, ...counts }) =>
      renderHelp(kind, counts)
    ),
    renderHelp("all", selfStartedHelp.all),
    `  ${usedVerdicts[selfStartedHelp.result]}`,
    "Proactive Messages a day, all kinds:",
    `  before ${messagesADay.perDayBefore} (${messagesADay.sentBefore} in 14 days), after ${messagesADay.perDayAfter ?? "no full day yet"} (${messagesADay.sentAfter} in ${messagesADay.daysAfter} days), ${messageVerdicts[messagesADay.result]}`,
    `Cost of the work that Billy starts, ${cost.days} days:`,
    ...cost.byWork.map(({ work, ...workCost }) =>
      renderCost(workNames[work], workCost)
    ),
    renderCost("all", cost.all),
    ...cost.byWork
      .filter(({ work }) => work === "goal_jobs")
      .map(
        ({ averageUsdPerDay, highestUsdPerDay }) =>
          `  goal jobs next to the Budget: ${usd(averageUsdPerDay)} a day, highest ${usd(highestUsdPerDay)}, of ${usd(cost.budgetUsd)} a day for all work that Billy starts`
      ),
    `  days at the Budget of ${usd(cost.budgetUsd)}: ${cost.daysAtBudget}`,
  ].join("\n");
