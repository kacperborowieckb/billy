import type { WebSearchProvider } from "../personal-agent/storage-values.ts";
import { TraceRetentionDaysSchema } from "../tracing/trace-retention-days.ts";
import type { TraceRetentionDays } from "../tracing/trace-retention-days.ts";

export interface BehaviorConfig {
  readonly maxToolSteps: number;
  readonly turnTimeLimitMillis: number;
  readonly jobTurnMaxToolSteps: number;
  readonly jobTurnTimeLimitMillis: number;
  readonly jobNotepadMaxCharacters: number;
  readonly jobCardExpiryMillis: number;
  readonly jobFileMaxCharacters: number;
  readonly endedJobInstanceDeleteDelayMillis: number;
  readonly maxRunningBackgroundJobs: number;
  readonly maxRunningOwnBackgroundJobs: number;
  readonly jobCostCapUsd: number;
  readonly jobMaxJobTurns: number;
  readonly jobTimeLimitMillis: number;
  readonly maxStubReplyRetries: number;
  readonly maxProfileCharacters: number;
  readonly maxLearnedStyleRules: number;
  readonly styleWriterMaxRunsPerDay: number;
  readonly styleWriterRecentOwnerMessages: number;
  readonly styleWriterTimeoutMillis: number;
  readonly maxStoredToolResultCharacters: number;
  readonly mcpConnectTimeoutMillis: number;
  readonly mcpCallTimeoutMillis: number;
  readonly firstLookGatherMillis: number;
  readonly mcpApprovalReadTimeoutMillis: number;
  readonly mcpResultMaxCharacters: number;
  readonly webSearchDefaultLimit: number;
  readonly webSearchTimeoutMillis: number;
  readonly webSearchCostUsd: Readonly<Record<WebSearchProvider, number>>;
  readonly pageReadMaxCharacters: number;
  readonly pageReadTimeoutMillis: number;
  readonly pageNavigationTimeoutMillis: number;
  readonly browserLatePageWaitMillis: number;
  readonly browserTaskMaxMovesWithNothingNew: number;
  readonly browserPageHoldMillis: number;
  readonly browserRunHourCostUsd: number;
  readonly ownerComputerHourCostUsd: number;
  readonly sideSessionRecentChatMessages: number;
  readonly reminderGraceMillis: number;
  readonly reminderCheckLeadMillis: number;
  readonly scheduledTaskDailyCostBudgetUsd: number;
  readonly maxActiveScheduledTasks: number;
  readonly maxActiveAgentSchedules: number;
  readonly selfStartedDailyCostBudgetUsd: number;
  readonly ownerDailyCostLimitUsd: number;
  readonly ownerMonthlyCostLimitUsd: number;
  readonly ownerCostLimitWarningShare: number;
  readonly unknownCostUsdPerMillionInputTokens: number;
  readonly unknownCostUsdPerMillionCachedInputTokens: number;
  readonly unknownCostUsdPerMillionOutputTokens: number;
  readonly unknownCostUsdForCallWithNoTokens: number;
  readonly proactiveResponseWindowMillis: number;
  readonly proactiveMessageBudget: number;
  readonly proactiveMergeWindowMillis: number;
  readonly typingRepeatMillis: number;
  readonly defaultReaction: string;
  readonly burstQuietMillis: number;
  readonly burstMaxWaitMillis: number;
  readonly burstMaxRestarts: number;
  readonly pendingApprovalExpiryMillis: number;
  readonly outboxDelayMillis: number;
  readonly maxProposalsPerRun: number;
  readonly maxListedUndoItems: number;
  readonly autoReviewRecentOwnerMessages: number;
  readonly jobEarlierOwnerMessages: number;
  readonly jobEarlierResults: number;
  readonly autoReviewTimeoutMillis: number;
  readonly autoReviewMaxRefusals: number;
  readonly maxUnaskedChangesPerRun: number;
  readonly followUpFocusMaxCharacters: number;
  readonly autoReviewDailyTokenBudget: number;
  readonly compactionHistoryTokenLimit: number;
  readonly compactionKeptTokens: number;
  readonly maxSummaryTokens: number;
  readonly compactionOutputTokenLimit: number;
  readonly scriptCpuMillis: number;
  readonly scriptReadCalls: number;
  readonly scriptWallMillis: number;
  readonly scriptResultMaxBytes: number;
  readonly scriptSnapshotMaxRows: number;
  readonly maxScriptRunsPerTurn: number;
  readonly maxIntentsPerRun: number;
  readonly scriptRunCostUsd: number;
  readonly maxPageRepairsPerRun: number;
  readonly maxPagePhoneScreens: number;
  readonly traceRetentionDays: TraceRetentionDays;
  readonly quietHours: { readonly start: string; readonly end: string };
  readonly defaultTimeZone?: string | undefined;
}

export const defaultBehaviorConfig: BehaviorConfig = {
  maxToolSteps: 8,
  turnTimeLimitMillis: 90_000,
  jobTurnMaxToolSteps: 20,
  jobTurnTimeLimitMillis: 5 * 60 * 1000,
  jobNotepadMaxCharacters: 4000,
  jobCardExpiryMillis: 7 * 24 * 60 * 60 * 1000,
  jobFileMaxCharacters: 200_000,
  endedJobInstanceDeleteDelayMillis: 60_000,
  maxRunningBackgroundJobs: 3,
  maxRunningOwnBackgroundJobs: 3,
  jobCostCapUsd: 0.5,
  jobMaxJobTurns: 30,
  jobTimeLimitMillis: 60 * 60 * 1000,
  maxStubReplyRetries: 2,
  maxProfileCharacters: 2000,
  maxLearnedStyleRules: 5,
  styleWriterMaxRunsPerDay: 10,
  styleWriterRecentOwnerMessages: 10,
  styleWriterTimeoutMillis: 45_000,
  maxStoredToolResultCharacters: 4000,
  mcpConnectTimeoutMillis: 30_000,
  mcpCallTimeoutMillis: 30_000,
  firstLookGatherMillis: 30_000,
  mcpApprovalReadTimeoutMillis: 15_000,
  mcpResultMaxCharacters: 8000,
  webSearchDefaultLimit: 5,
  webSearchTimeoutMillis: 15_000,
  webSearchCostUsd: { exa: 0.007, linkup: 0.005, ceramic: 0.00025 },
  pageReadMaxCharacters: 20_000,
  pageReadTimeoutMillis: 30_000,
  pageNavigationTimeoutMillis: 20_000,
  browserLatePageWaitMillis: 8000,
  browserTaskMaxMovesWithNothingNew: 10,
  browserPageHoldMillis: 15 * 60_000,
  browserRunHourCostUsd: 0.09,
  ownerComputerHourCostUsd: 0.2,
  sideSessionRecentChatMessages: 6,
  reminderGraceMillis: 5 * 60 * 1000,
  reminderCheckLeadMillis: 5 * 60 * 1000,
  scheduledTaskDailyCostBudgetUsd: 1,
  maxActiveScheduledTasks: 10,
  maxActiveAgentSchedules: 20,
  selfStartedDailyCostBudgetUsd: 0.5,
  ownerDailyCostLimitUsd: 3,
  ownerMonthlyCostLimitUsd: 30,
  ownerCostLimitWarningShare: 0.8,
  unknownCostUsdPerMillionInputTokens: 2,
  unknownCostUsdPerMillionCachedInputTokens: 0.1,
  unknownCostUsdPerMillionOutputTokens: 10,
  unknownCostUsdForCallWithNoTokens: 0.25,
  proactiveResponseWindowMillis: 24 * 60 * 60 * 1000,
  proactiveMessageBudget: 3,
  proactiveMergeWindowMillis: 30 * 60 * 1000,
  typingRepeatMillis: 4000,
  defaultReaction: "👍",
  burstQuietMillis: 2500,
  burstMaxWaitMillis: 10_000,
  burstMaxRestarts: 2,
  pendingApprovalExpiryMillis: 24 * 60 * 60 * 1000,
  outboxDelayMillis: 20_000,
  maxProposalsPerRun: 3,
  maxListedUndoItems: 5,
  autoReviewRecentOwnerMessages: 10,
  jobEarlierOwnerMessages: 10,
  jobEarlierResults: 10,
  autoReviewTimeoutMillis: 45_000,
  autoReviewMaxRefusals: 3,
  maxUnaskedChangesPerRun: 3,
  followUpFocusMaxCharacters: 200,
  autoReviewDailyTokenBudget: 200_000,
  compactionHistoryTokenLimit: 30_000,
  compactionKeptTokens: 8000,
  maxSummaryTokens: 1500,
  compactionOutputTokenLimit: 8000,
  scriptCpuMillis: 50,
  scriptReadCalls: 50,
  scriptWallMillis: 2000,
  scriptResultMaxBytes: 32_768,
  scriptSnapshotMaxRows: 10_000,
  maxScriptRunsPerTurn: 4,
  maxIntentsPerRun: 10,
  scriptRunCostUsd: 0.002,
  maxPageRepairsPerRun: 2,
  maxPagePhoneScreens: 8,
  traceRetentionDays: TraceRetentionDaysSchema.make(30),
  quietHours: { start: "22:00", end: "08:00" },
};
