import { Schema } from "effect";

import { riskClasses } from "../approval/risk-class.ts";
import { costLimitWindows } from "../cost-limit/cost-limit-setting.ts";
import {
  OnboardingOutcomeSchema,
  OnboardingTopicSchema,
} from "../onboarding/onboarding-topics.ts";
import {
  approvalAnswers,
  mcpCallStatuses,
  mcpConnectionStates,
  approvalRunResults,
  failedTurnKinds,
  failureKinds,
  noteChanges,
  openLoopClosedReasons,
  proactiveFoldReasons,
  proactiveHoldReasons,
  proactiveMuteChanges,
  ownerPreferenceKeys,
  proactiveOutcomes,
  profileEntryKinds,
  reviewAnswers,
  reviewFallbacks,
  retiredAllowRuleEndReasons,
  sendFailureKinds,
  turnModelTasks,
  webSearchFailureReasons,
  webSearchProviders,
  webSearchStatuses,
} from "../personal-agent/storage-values.ts";

const ServerQuestionJournalFields = Schema.Struct({
  catalogId: Schema.String,
  tool: Schema.String,
  field: Schema.String,
});

export const RestartRecordSchema = Schema.Struct({
  coveredEventIds: Schema.Array(Schema.String),
  newEventIds: Schema.Array(Schema.String),
});

const StoredRiskClassSchema = Schema.Union([
  Schema.Literals(riskClasses),
  Schema.Literal("approve").transform("needsApproval"),
]);

const TurnFailureRecordSchema = Schema.Struct({
  kind: Schema.Literals(failureKinds),
  turnKind: Schema.Literals(failedTurnKinds),
  httpStatus: Schema.optionalKey(Schema.Int),
  modelId: Schema.optionalKey(Schema.String),
});

const retiredAllowRuleCallFields = {
  allowRuleId: Schema.optionalKey(Schema.String),
};

const retiredAllowRuleRecords = {
  AllowRuleStarted: {
    eventId: Schema.String,
    allowRuleId: Schema.String,
    catalogId: Schema.String,
    tool: Schema.String,
    expiresAt: Schema.String,
  },
  AllowRuleEnded: {
    eventId: Schema.String,
    allowRuleId: Schema.String,
    catalogId: Schema.String,
    tool: Schema.String,
    reason: Schema.Literals(retiredAllowRuleEndReasons),
  },
};

export const JournalRecordSchema = Schema.TaggedUnion({
  EventReceived: {
    eventId: Schema.String,
    restart: Schema.optionalKey(RestartRecordSchema),
  },
  AnsweredByTurn: { eventId: Schema.String, turnEventId: Schema.String },
  TurnFailed: {
    eventId: Schema.String,
    reason: Schema.String,
    failure: Schema.optionalKey(TurnFailureRecordSchema),
  },
  ReplyPlanned: {
    eventId: Schema.String,
    text: Schema.String,
    reaction: Schema.optionalKey(
      Schema.Struct({
        conversationId: Schema.String,
        channelMessageId: Schema.String,
        emoji: Schema.String,
      })
    ),
  },
  SendStarted: { eventId: Schema.String },
  ReplySent: {
    eventId: Schema.String,
    channelMessageId: Schema.String,
    earlierChannelMessageIds: Schema.optionalKey(Schema.Array(Schema.String)),
  },
  ReplyFailed: {
    eventId: Schema.String,
    reason: Schema.String,
    httpStatus: Schema.optionalKey(Schema.Int),
    failureKind: Schema.optionalKey(Schema.Literals(sendFailureKinds)),
    mayBeInChat: Schema.optionalKey(Schema.Boolean),
  },
  StayedSilent: { eventId: Schema.String },
  NoteCaptured: { eventId: Schema.String, noteId: Schema.String },
  NoteUpdated: {
    eventId: Schema.String,
    noteId: Schema.String,
    change: Schema.Literals(noteChanges),
  },
  OpenLoopOpened: {
    eventId: Schema.String,
    noteId: Schema.String,
    kind: Schema.String,
    dueAt: Schema.NullOr(Schema.String),
  },
  OpenLoopChanged: {
    eventId: Schema.String,
    noteId: Schema.String,
    kind: Schema.String,
    dueAt: Schema.NullOr(Schema.String),
  },
  OpenLoopClosed: {
    eventId: Schema.String,
    noteId: Schema.String,
    reason: Schema.Literals(openLoopClosedReasons),
  },
  ProfileEntryAdded: {
    eventId: Schema.String,
    entryId: Schema.String,
    kind: Schema.Literals(profileEntryKinds),
  },
  ProfileEntryRemoved: { eventId: Schema.String, entryId: Schema.String },
  StyleWriterStarted: { eventId: Schema.String },
  ScheduleSet: { eventId: Schema.String, scheduleId: Schema.String },
  ScheduleChanged: { eventId: Schema.String, scheduleId: Schema.String },
  ScheduleCancelled: { eventId: Schema.String, scheduleId: Schema.String },
  ScheduleFired: {
    eventId: Schema.String,
    scheduleId: Schema.String,
    dueAt: Schema.String,
  },
  ReminderLate: {
    eventId: Schema.String,
    scheduleId: Schema.String,
    dueAt: Schema.String,
    lateByMillis: Schema.Number,
  },
  ScheduledTaskSkipped: {
    eventId: Schema.String,
    scheduleId: Schema.String,
    dueAt: Schema.String,
    dailyCostBudgetUsd: Schema.optionalKey(Schema.Number),
    costSpentUsd: Schema.optionalKey(Schema.Number),
    dailyTokenBudget: Schema.optionalKey(Schema.Number),
    tokensSpent: Schema.optionalKey(Schema.Number),
    ownerCostLimitWindow: Schema.optionalKey(Schema.Literals(costLimitWindows)),
  },
  OwnerCostLimitReached: {
    eventId: Schema.String,
    window: Schema.Literals(costLimitWindows),
    limitUsd: Schema.Number,
    spentUsd: Schema.Number,
    turnKind: Schema.Literals(turnModelTasks),
  },
  OwnerCostLimitWarned: {
    eventId: Schema.String,
    window: Schema.Literals(costLimitWindows),
    limitUsd: Schema.Number,
    spentUsd: Schema.Number,
  },
  BriefCreated: { eventId: Schema.String, scheduleId: Schema.String },
  ProactiveMessageHeld: {
    eventId: Schema.String,
    scheduleId: Schema.String,
    fromDueAt: Schema.String,
    toDueAt: Schema.String,
    reason: Schema.Literals(proactiveHoldReasons),
  },
  ProactiveMessageFolded: {
    eventId: Schema.String,
    scheduleId: Schema.String,
    openLoopIds: Schema.Array(Schema.String),
    reason: Schema.Literals(proactiveFoldReasons),
  },
  ProactiveMessageSkipped: {
    eventId: Schema.String,
    scheduleId: Schema.String,
    openLoopIds: Schema.Array(Schema.String),
    reason: Schema.Literals(proactiveFoldReasons),
  },
  ProactiveMessagePlanned: { eventId: Schema.String },
  ProactiveMessageMerged: {
    eventId: Schema.String,
    merged: Schema.Array(
      Schema.Struct({ scheduleId: Schema.String, dueAt: Schema.String })
    ),
  },
  ProactiveMuteChanged: {
    eventId: Schema.String,
    change: Schema.Literals(proactiveMuteChanges),
    openLoopIds: Schema.Array(Schema.String),
    kinds: Schema.Array(Schema.String),
  },
  ProactiveMessageOutcome: {
    eventId: Schema.String,
    outcome: Schema.Literals(proactiveOutcomes),
    connectedEventId: Schema.NullOr(Schema.String),
  },
  ScheduleCompleted: { eventId: Schema.String, scheduleId: Schema.String },
  ScheduleRescheduled: {
    eventId: Schema.String,
    scheduleId: Schema.String,
    nextDueAt: Schema.String,
  },
  AutoReviewed: {
    eventId: Schema.String,
    toolName: Schema.String,
    answer: Schema.Literals(reviewAnswers),
    fallback: Schema.optionalKey(Schema.Literals(reviewFallbacks)),
    ...retiredAllowRuleCallFields,
  },
  ...retiredAllowRuleRecords,
  ApprovalPending: {
    eventId: Schema.String,
    pendingApprovalId: Schema.String,
    toolName: Schema.String,
    serverQuestion: Schema.optionalKey(ServerQuestionJournalFields),
    proposal: Schema.optionalKey(
      Schema.Struct({
        choices: Schema.Array(
          Schema.Struct({ toolNames: Schema.Array(Schema.String) })
        ),
      })
    ),
    batch: Schema.optionalKey(
      Schema.Struct({ toolNames: Schema.Array(Schema.String) })
    ),
  },
  ApprovalAnswered: {
    eventId: Schema.String,
    pendingApprovalId: Schema.String,
    answer: Schema.Literals(approvalAnswers),
    choice: Schema.optionalKey(Schema.Int),
    serverQuestion: Schema.optionalKey(
      Schema.Struct({
        ...ServerQuestionJournalFields.fields,
        value: Schema.String,
      })
    ),
  },
  ApprovalExpired: {
    eventId: Schema.String,
    pendingApprovalId: Schema.String,
  },
  ApprovalWithdrawn: {
    eventId: Schema.String,
    pendingApprovalId: Schema.String,
  },
  ApprovalRun: {
    eventId: Schema.String,
    pendingApprovalId: Schema.String,
    result: Schema.Literals(approvalRunResults),
    reason: Schema.optionalKey(Schema.String),
    actionIndex: Schema.optionalKey(Schema.Int),
  },
  McpToolCalled: {
    eventId: Schema.String,
    catalogId: Schema.String,
    tool: Schema.String,
    riskClass: StoredRiskClassSchema,
    status: Schema.Literals(mcpCallStatuses),
    ...retiredAllowRuleCallFields,
  },
  WebSearched: {
    eventId: Schema.String,
    provider: Schema.Literals(webSearchProviders),
    status: Schema.Literals(webSearchStatuses),
    reason: Schema.optionalKey(Schema.Literals(webSearchFailureReasons)),
    resultCount: Schema.Int,
  },
  McpConnectionAdded: {
    eventId: Schema.String,
    catalogId: Schema.String,
  },
  McpConnectionRemoved: {
    eventId: Schema.String,
    catalogId: Schema.String,
    revocation: Schema.Literals(["revoked", "failed", "not_attempted"]),
  },
  McpToolDefinitionChanged: {
    eventId: Schema.String,
    catalogId: Schema.String,
    tool: Schema.String,
  },
  McpConnectionStateChanged: {
    eventId: Schema.String,
    catalogId: Schema.String,
    state: Schema.Literals(mcpConnectionStates),
  },
  OwnerPreferenceChanged: {
    eventId: Schema.String,
    preference: Schema.Literals(ownerPreferenceKeys),
    value: Schema.String,
  },
  OnboardingTopicEnded: {
    eventId: Schema.String,
    topic: OnboardingTopicSchema,
    outcome: OnboardingOutcomeSchema,
  },
  OnboardingTopicAsked: {
    eventId: Schema.String,
    topic: OnboardingTopicSchema,
  },
});

export type JournalRecord = typeof JournalRecordSchema.Type;
