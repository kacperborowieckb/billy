import { Schema } from "effect";

import { selfStartedKinds } from "../goal-lesson/goal-lesson-values.ts";

export const selfStartedWorkKinds = [
  "quiet_looks",
  "goal_jobs",
  "reminder_checks",
  "goal_plans",
  "briefs",
  "follow_ups_and_coaching",
  "night_review",
] as const;

export type SelfStartedWork = (typeof selfStartedWorkKinds)[number];

export const selfStartedHelpResults = [
  "met",
  "not_met",
  "too_early",
  "no_results",
] as const;

export const releaseComparisonResults = [
  "met",
  "not_met",
  "too_early",
  "baseline_incomplete",
] as const;

const RequestWeekSchema = Schema.Struct({
  week: Schema.Int,
  from: Schema.String,
  to: Schema.String,
  ended: Schema.Boolean,
  requests: Schema.Int,
  answers: Schema.Int,
});

export type RequestWeek = typeof RequestWeekSchema.Type;

const RequestComparisonSchema = Schema.Struct({
  requestsPerWeekBefore: Schema.Number,
  requestsPerWeekAfter: Schema.NullOr(Schema.Number),
  dropPercent: Schema.NullOr(Schema.Number),
  result: Schema.Literals(releaseComparisonResults),
});

export type RequestComparison = typeof RequestComparisonSchema.Type;

const GoalMessageCountsSchema = Schema.Struct({
  sent: Schema.Int,
  useful: Schema.Int,
  notUseful: Schema.Int,
  unclear: Schema.Int,
  notLabelled: Schema.Int,
  usefulPercent: Schema.NullOr(Schema.Number),
});

export type GoalMessageCounts = typeof GoalMessageCountsSchema.Type;

const BriefHelpCountsSchema = Schema.Struct({
  briefs: Schema.Int,
  results: Schema.Int,
  questions: Schema.Int,
  webSearchQuestions: Schema.Int,
  suggestedWatches: Schema.Int,
  accepted: Schema.Int,
  declined: Schema.Int,
  notAnswered: Schema.Int,
});

export type BriefHelpCounts = typeof BriefHelpCountsSchema.Type;

const selfStartedHelpFields = {
  told: Schema.Int,
  used: Schema.Int,
  usedPercent: Schema.NullOr(Schema.Number),
  useful: Schema.Int,
  notUseful: Schema.Int,
  unclear: Schema.Int,
  notLabelled: Schema.Int,
  ownMessages: Schema.Int,
};

const SelfStartedHelpCountsSchema = Schema.Struct(selfStartedHelpFields);

export type SelfStartedHelpCounts = typeof SelfStartedHelpCountsSchema.Type;

const SelfStartedHelpSchema = Schema.Struct({
  byKind: Schema.Array(
    Schema.Struct({
      kind: Schema.Literals(selfStartedKinds),
      ...selfStartedHelpFields,
    })
  ),
  all: SelfStartedHelpCountsSchema,
  result: Schema.Literals(selfStartedHelpResults),
});

export type SelfStartedHelp = typeof SelfStartedHelpSchema.Type;

const MessagesADaySchema = Schema.Struct({
  sentBefore: Schema.Int,
  sentAfter: Schema.Int,
  daysAfter: Schema.Number,
  perDayBefore: Schema.Number,
  perDayAfter: Schema.NullOr(Schema.Number),
  result: Schema.Literals(releaseComparisonResults),
});

export type MessagesADay = typeof MessagesADaySchema.Type;

const costFields = {
  modelCalls: Schema.Int,
  inputTokens: Schema.Int,
  cachedInputTokens: Schema.Int,
  outputTokens: Schema.Int,
  totalUsd: Schema.Number,
  averageUsdPerDay: Schema.Number,
  highestUsdPerDay: Schema.Number,
};

const WorkCostSchema = Schema.Struct({
  work: Schema.Literals(selfStartedWorkKinds),
  ...costFields,
});

export type WorkCost = typeof WorkCostSchema.Type;

const SelfStartedCostSchema = Schema.Struct({
  days: Schema.Number,
  byWork: Schema.Array(WorkCostSchema),
  all: Schema.Struct(costFields),
  budgetUsd: Schema.Number,
  daysAtBudget: Schema.Int,
});

export type SelfStartedCost = typeof SelfStartedCostSchema.Type;

export const waysToOwner = [
  "brief",
  "quiet_look",
  "paused",
  "muted",
  "goal_not_active",
  "dropped",
  "none",
] as const;

export type WayToOwner = (typeof waysToOwner)[number];

const WaitingResultSchema = Schema.Struct({
  helpId: Schema.String,
  goalPlanId: Schema.String,
  readyAt: Schema.String,
  way: Schema.Literals(waysToOwner),
});

export type WaitingResult = typeof WaitingResultSchema.Type;

export const GoalsReportSchema = Schema.Struct({
  release: Schema.String,
  readAt: Schema.String,
  firstOwnerMessageAt: Schema.NullOr(Schema.String),
  weeks: Schema.Array(RequestWeekSchema),
  comparison: RequestComparisonSchema,
  goalMessages: GoalMessageCountsSchema,
  helpInBriefs: BriefHelpCountsSchema,
  waitingResults: Schema.Array(WaitingResultSchema),
  selfStartedHelp: SelfStartedHelpSchema,
  messagesADay: MessagesADaySchema,
  cost: SelfStartedCostSchema,
});

export type GoalsReport = typeof GoalsReportSchema.Type;
