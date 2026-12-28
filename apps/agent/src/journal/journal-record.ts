import { Schema } from "effect";

import { callClasses } from "../approval/call-class.ts";
import { ChannelNameSchema } from "../channels/channel-name.ts";
import { contactDetailNames } from "../contact-details/contact-detail-names.ts";
import { costLimitWindows } from "../cost-limit/cost-limit-setting.ts";
import { firstLookEndedFields } from "../first-look/first-look-record.ts";
import { goalPlanChanges } from "../goal-plan/goal-plan-values.ts";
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
  reviewJobs,
  retiredAllowRuleEndReasons,
  sendFailureKinds,
  turnModelTasks,
} from "../personal-agent/storage-values.ts";
import { CodeText, ContentText, IdText, TimeText } from "./journal-field.ts";
import { webReadRecords } from "./web-read-records.ts";

const ServerQuestionJournalFields = Schema.Struct({
  catalogId: IdText,
  tool: CodeText,
  field: CodeText,
});

export const RestartRecordSchema = Schema.Struct({
  coveredEventIds: Schema.Array(IdText),
  newEventIds: Schema.Array(IdText),
});

const TurnFailureRecordSchema = Schema.Struct({
  kind: Schema.Literals(failureKinds),
  turnKind: Schema.Literals(failedTurnKinds),
  httpStatus: Schema.optionalKey(Schema.Int),
  modelId: Schema.optionalKey(CodeText),
});

const retiredAllowRuleCallFields = {
  allowRuleId: Schema.optionalKey(IdText),
};

const retiredAllowRuleRecords = {
  AllowRuleStarted: {
    eventId: IdText,
    allowRuleId: IdText,
    catalogId: IdText,
    tool: CodeText,
    expiresAt: TimeText,
  },
  AllowRuleEnded: {
    eventId: IdText,
    allowRuleId: IdText,
    catalogId: IdText,
    tool: CodeText,
    reason: Schema.Literals(retiredAllowRuleEndReasons),
  },
};

export const JournalRecordSchema = Schema.TaggedUnion({
  EventReceived: {
    eventId: IdText,
    restart: Schema.optionalKey(RestartRecordSchema),
  },
  AnsweredByTurn: { eventId: IdText, turnEventId: IdText },
  TurnFailed: {
    eventId: IdText,
    reason: ContentText,
    failure: Schema.optionalKey(TurnFailureRecordSchema),
  },
  ReplyPlanned: {
    eventId: IdText,
    text: ContentText,
    reaction: Schema.optionalKey(
      Schema.Struct({
        conversationId: IdText,
        channelMessageId: IdText,
        emoji: CodeText,
      })
    ),
  },
  SendStarted: { eventId: IdText },
  ReplySent: {
    eventId: IdText,
    channelMessageId: IdText,
    earlierChannelMessageIds: Schema.optionalKey(Schema.Array(IdText)),
  },
  ReplyFailed: {
    eventId: IdText,
    reason: ContentText,
    httpStatus: Schema.optionalKey(Schema.Int),
    failureKind: Schema.optionalKey(Schema.Literals(sendFailureKinds)),
    mayBeInChat: Schema.optionalKey(Schema.Boolean),
  },
  StayedSilent: { eventId: IdText },
  NoteCaptured: { eventId: IdText, noteId: IdText },
  NoteUpdated: {
    eventId: IdText,
    noteId: IdText,
    change: Schema.Literals(noteChanges),
  },
  NoteReplaced: {
    eventId: IdText,
    noteId: IdText,
    replacedByNoteId: IdText,
  },
  OpenLoopOpened: {
    eventId: IdText,
    noteId: IdText,
    kind: ContentText,
    dueAt: Schema.NullOr(TimeText),
  },
  OpenLoopChanged: {
    eventId: IdText,
    noteId: IdText,
    kind: ContentText,
    dueAt: Schema.NullOr(TimeText),
  },
  OpenLoopClosed: {
    eventId: IdText,
    noteId: IdText,
    reason: Schema.Literals(openLoopClosedReasons),
  },
  ProfileEntryAdded: {
    eventId: IdText,
    entryId: IdText,
    kind: Schema.Literals(profileEntryKinds),
  },
  ProfileEntryRemoved: { eventId: IdText, entryId: IdText },
  ContactDetailSet: {
    eventId: IdText,
    detailId: IdText,
    name: Schema.Literals(contactDetailNames),
  },
  ContactDetailEnded: {
    eventId: IdText,
    detailId: IdText,
    name: Schema.Literals(contactDetailNames),
  },
  StyleWriterStarted: { eventId: IdText },
  ScheduleSet: { eventId: IdText, scheduleId: IdText },
  ScheduleChanged: {
    eventId: IdText,
    scheduleId: IdText,
    changesText: Schema.optionalKey(Schema.Boolean),
  },
  ScheduleCancelled: { eventId: IdText, scheduleId: IdText },
  ScheduleFired: {
    eventId: IdText,
    scheduleId: IdText,
    dueAt: TimeText,
  },
  ReminderLate: {
    eventId: IdText,
    scheduleId: IdText,
    dueAt: TimeText,
    lateByMillis: Schema.Number,
  },
  ScheduledTaskSkipped: {
    eventId: IdText,
    scheduleId: IdText,
    dueAt: TimeText,
    dailyCostBudgetUsd: Schema.optionalKey(Schema.Number),
    costSpentUsd: Schema.optionalKey(Schema.Number),
    dailyTokenBudget: Schema.optionalKey(Schema.Number),
    tokensSpent: Schema.optionalKey(Schema.Number),
    ownerCostLimitWindow: Schema.optionalKey(Schema.Literals(costLimitWindows)),
  },
  OwnerCostLimitReached: {
    eventId: IdText,
    window: Schema.Literals(costLimitWindows),
    limitUsd: Schema.Number,
    spentUsd: Schema.Number,
    turnKind: Schema.Literals(turnModelTasks),
  },
  OwnerCostLimitWarned: {
    eventId: IdText,
    window: Schema.Literals(costLimitWindows),
    limitUsd: Schema.Number,
    spentUsd: Schema.Number,
  },
  BriefCreated: { eventId: IdText, scheduleId: IdText },
  ExtraBriefSet: { eventId: IdText, scheduleId: IdText },
  ProactiveMessageHeld: {
    eventId: IdText,
    scheduleId: IdText,
    fromDueAt: TimeText,
    toDueAt: TimeText,
    reason: Schema.Literals(proactiveHoldReasons),
  },
  ProactiveMessageFolded: {
    eventId: IdText,
    scheduleId: IdText,
    openLoopIds: Schema.Array(IdText),
    reason: Schema.Literals(proactiveFoldReasons),
  },
  ProactiveMessageSkipped: {
    eventId: IdText,
    scheduleId: IdText,
    openLoopIds: Schema.Array(IdText),
    reason: Schema.Literals(proactiveFoldReasons),
  },
  ProactiveMessagePlanned: { eventId: IdText },
  ProactiveMessageMerged: {
    eventId: IdText,
    merged: Schema.Array(
      Schema.Struct({ scheduleId: IdText, dueAt: TimeText })
    ),
  },
  ProactiveMuteChanged: {
    eventId: IdText,
    change: Schema.Literals(proactiveMuteChanges),
    openLoopIds: Schema.Array(IdText),
    kinds: Schema.Array(ContentText),
    goalPlanIds: Schema.optionalKey(Schema.Array(IdText)),
  },
  ProactiveMessageOutcome: {
    eventId: IdText,
    outcome: Schema.Literals(proactiveOutcomes),
    connectedEventId: Schema.NullOr(IdText),
  },
  ScheduleCompleted: { eventId: IdText, scheduleId: IdText },
  ScheduleRescheduled: {
    eventId: IdText,
    scheduleId: IdText,
    nextDueAt: TimeText,
  },
  AutoReviewed: {
    eventId: IdText,
    toolName: CodeText,
    job: Schema.optionalKey(Schema.Literals(reviewJobs)),
    answer: Schema.Literals(reviewAnswers),
    fallback: Schema.optionalKey(Schema.Literals(reviewFallbacks)),
    ...retiredAllowRuleCallFields,
  },
  ...retiredAllowRuleRecords,
  ApprovalPending: {
    eventId: IdText,
    pendingApprovalId: IdText,
    toolName: CodeText,
    serverQuestion: Schema.optionalKey(ServerQuestionJournalFields),
    proposal: Schema.optionalKey(
      Schema.Struct({
        choices: Schema.Array(
          Schema.Struct({ toolNames: Schema.Array(CodeText) })
        ),
      })
    ),
    batch: Schema.optionalKey(
      Schema.Struct({ toolNames: Schema.Array(CodeText) })
    ),
  },
  ApprovalAnswered: {
    eventId: IdText,
    pendingApprovalId: IdText,
    answer: Schema.Literals(approvalAnswers),
    choice: Schema.optionalKey(Schema.Int),
    selectionSize: Schema.optionalKey(Schema.Int),
    serverQuestion: Schema.optionalKey(
      Schema.Struct({
        ...ServerQuestionJournalFields.fields,
        value: ContentText,
      })
    ),
  },
  ApprovalExpired: {
    eventId: IdText,
    pendingApprovalId: IdText,
  },
  ApprovalReminded: {
    eventId: IdText,
    pendingApprovalId: IdText,
    channel: ChannelNameSchema,
  },
  ApprovalWithdrawn: {
    eventId: IdText,
    pendingApprovalId: IdText,
  },
  ApprovalRun: {
    eventId: IdText,
    pendingApprovalId: IdText,
    result: Schema.Literals(approvalRunResults),
    reason: Schema.optionalKey(ContentText),
    actionIndex: Schema.optionalKey(Schema.Int),
  },
  GrantStored: {
    eventId: IdText,
    pendingApprovalId: IdText,
    catalogId: IdText,
    tool: CodeText,
  },
  GrantRevoked: {
    eventId: IdText,
    pendingApprovalId: IdText,
    catalogId: IdText,
    tool: CodeText,
  },
  OutboxSendCancelled: {
    eventId: IdText,
    catalogId: IdText,
    tool: CodeText,
  },
  McpToolCalled: {
    eventId: IdText,
    catalogId: IdText,
    tool: CodeText,
    callClass: Schema.optionalKey(Schema.Literals(callClasses)),
    status: Schema.Literals(mcpCallStatuses),
    ...retiredAllowRuleCallFields,
  },
  ...webReadRecords,
  McpConnectionAdded: {
    eventId: IdText,
    catalogId: IdText,
  },
  FirstLookEnded: firstLookEndedFields,
  McpConnectionRemoved: {
    eventId: IdText,
    catalogId: IdText,
    revocation: Schema.Literals(["revoked", "failed", "not_attempted"]),
  },
  McpToolDefinitionChanged: {
    eventId: IdText,
    catalogId: IdText,
    tool: CodeText,
  },
  McpConnectionStateChanged: {
    eventId: IdText,
    catalogId: IdText,
    state: Schema.Literals(mcpConnectionStates),
  },
  OwnerPreferenceChanged: {
    eventId: IdText,
    preference: Schema.Literals(ownerPreferenceKeys),
    value: ContentText,
  },
  OnboardingTopicEnded: {
    eventId: IdText,
    topic: OnboardingTopicSchema,
    outcome: OnboardingOutcomeSchema,
  },
  OnboardingTopicAsked: {
    eventId: IdText,
    topic: OnboardingTopicSchema,
  },
  OnboardingQuestionAsked: { eventId: IdText },
  OnboardingEnded: { eventId: IdText },
  ProfileQuestionAsked: { eventId: IdText, entryId: IdText },
  ReminderSkipped: {
    eventId: IdText,
    scheduleId: IdText,
    doneTurnEventId: IdText,
  },
  GoalPlanStarted: { eventId: IdText, goalPlanId: IdText },
  GoalPlanChanged: {
    eventId: IdText,
    goalPlanId: IdText,
    change: Schema.Literals(goalPlanChanges),
  },
  GoalPlanQuestionAsked: { eventId: IdText, goalPlanId: IdText },
  Forgotten: {
    eventId: IdText,
    forgetId: IdText,
    forgottenAt: TimeText,
    pendingApprovalId: IdText,
    storeCounts: Schema.Array(
      Schema.Struct({
        store: CodeText,
        treatment: CodeText,
        rows: Schema.Int,
      })
    ),
    noteIds: Schema.Array(IdText),
    profileEntryIds: Schema.Array(IdText),
    contactDetailIds: Schema.optionalKey(Schema.Array(IdText)),
    routineIds: Schema.optionalKey(Schema.Array(IdText)),
    scheduleIds: Schema.Array(IdText),
    fileIds: Schema.optionalKey(Schema.Array(IdText)),
    triggerIds: Schema.optionalKey(Schema.Array(IdText)),
    goalPlanIds: Schema.optionalKey(Schema.Array(IdText)),
    openSteps: Schema.Array(CodeText),
  },
  ForgetStepDone: {
    eventId: IdText,
    forgetId: IdText,
    step: CodeText,
  },
});

export type JournalRecord = typeof JournalRecordSchema.Type;
