export const eventKinds = [
  "OwnerMessage",
  "ScheduleFired",
  "ApprovalAnswered",
  "UndoPressed",
  "TriggerFired",
] as const;

export { approvalAnswers } from "@repo/contracts/approval";

export const callApprovalKinds = [
  "approval",
  "server_question",
  "forget_plan",
] as const;

export const pendingApprovalKinds = [
  ...callApprovalKinds,
  "choice_proposal",
  "batch",
] as const;

export const retiredAllowRuleEndReasons = [
  "expired",
  "rejected",
  "replaced",
  "definition_changed",
  "connection_removed",
] as const;

export const approvalRunResults = [
  "executed",
  "failed",
  "unconfirmed",
  "asked",
] as const;

export const proposalActionStates = ["started", ...approvalRunResults] as const;

export type ProposalActionState = (typeof proposalActionStates)[number];

export const inboxStates = ["pending", "done", "failed"] as const;

export const conversationRowKinds = [
  "input",
  "step",
  "reply",
  "write_back",
  "approval_status",
  "receipt",
  "summary",
] as const;

export type ConversationRowKind = (typeof conversationRowKinds)[number];

export const writeBackKinds = [
  "Brief",
  "Follow-up",
  "Scheduled Task",
  "Reminder",
  "Schedule",
  "Check-in",
  "Coaching",
  "Trigger",
  "Goal",
] as const;

export type WriteBackKind = (typeof writeBackKinds)[number];

export const trustLevels = ["owner", "untrusted"] as const;

export const carriedStartReasons = [
  "carried_row",
  "carried_summary",
  "carried_pending_approval",
  "carried_routine",
] as const;

export const startReasons = [
  "own_outside_text",
  ...carriedStartReasons,
] as const;

export const noteChanges = [
  "text",
  "links",
  "text_and_links",
  "restored",
  "removed",
] as const;

export const openLoopStates = ["open", "closed"] as const;

export const openLoopClosedReasons = ["done", "dropped", "replaced"] as const;

export const profileEntryKinds = ["fact", "style_rule"] as const;

export const profileEntrySources = ["owner", "agent"] as const;

export const ownerPreferenceKeys = [
  "time_zone",
  "quiet_hours",
  "muted_proactive_messages",
  "proactive_message_budget",
  "identity_preset",
  "primary_channel",
  "coaching_level",
  "muted_coaching_signals",
  "own_work",
  "detail_level",
] as const;

export const ownerPreferenceSources = ["owner", "guess", "connection"] as const;

export const turnResults = [
  "model_replied",
  "model_failed",
  "reminder_delivered",
  "reminder_delivery_failed",
  "scheduled_task_replied",
  "scheduled_task_failed",
  "scheduled_task_skipped",
  "proactive_message_sent",
  "proactive_message_failed",
  "proactive_message_held",
  "proactive_message_folded",
  "proactive_message_skipped",
  "trigger_replied",
  "trigger_failed",
  "trigger_check_fired",
  "trigger_check_failed",
  "stored_script_ran",
  "stored_script_failed",
  "night_review_ran",
  "night_review_failed",
] as const;

export const outcomeKinds = ["reply", "reaction", "silent"] as const;

export type OutcomeKind = (typeof outcomeKinds)[number];

export const scheduleActions = [
  "send_text",
  "run_prompt",
  "check_in",
  "coach",
  "night_review",
  "run_stored_script",
  "quiet_look",
  "planned_job",
  "first_look",
] as const;

export const scheduleSetBy = ["owner", "agent"] as const;

export const promptOrigins = ["owner_asked", "code", "model_text"] as const;

export const scheduleStates = ["active", "done", "cancelled"] as const;

export const modelTasks = [
  "file_extract",
  "reply",
  "scheduled_task",
  "proactive",
  "eval_judge",
  "compaction",
  "auto_review",
  "style_writer",
  "memory_review",
  "outcome_review",
  "goal_planning",
  "reminder_check",
  "quiet_look",
  "background_job",
  "trigger",
  "page_look",
] as const;

export const selfStartedTasks = [
  "proactive",
  "memory_review",
  "outcome_review",
  "goal_planning",
  "reminder_check",
  "quiet_look",
] as const satisfies readonly (typeof modelTasks)[number][];

export const toolCostTasks = [
  "script_run",
  "trigger_check",
  "web_search",
  "page_read",
  "browser_task",
  "page_picture",
] as const;

export type ToolCostTask = (typeof toolCostTasks)[number];

export const usageTasks = [...modelTasks, ...toolCostTasks] as const;

export type UsageTask = (typeof usageTasks)[number];

export const turnModelTasks = [
  "reply",
  "scheduled_task",
  "proactive",
  "trigger",
] as const;

export type TurnModelTask = (typeof turnModelTasks)[number];

export const failedTurnKinds = [...turnModelTasks, "reminder"] as const;

export type FailedTurnKind = (typeof failedTurnKinds)[number];

export const sendFailureKinds = ["send_failed", "send_unconfirmed"] as const;

export type SendFailureKind = (typeof sendFailureKinds)[number];

export const failureKinds = [
  "model_timeout",
  "turn_time_limit",
  "gateway_error",
  "model_error",
  "invalid_output",
  "step_limit",
  "steps_not_kept",
  ...sendFailureKinds,
] as const;

export type FailureKind = (typeof failureKinds)[number];

export const sessionTasks = [...turnModelTasks, "compaction"] as const;

export type SessionTask = (typeof sessionTasks)[number];

export const historyBreaks = ["compaction", "stub_in_turn_before"] as const;

export type HistoryBreak = (typeof historyBreaks)[number];

export const plannedMisses = [
  "no_earlier_call",
  "cache_lifetime",
  "deploy",
  "owner_context_changed",
  ...historyBreaks,
] as const;

export type PlannedMiss = (typeof plannedMisses)[number];

export const proactiveOutcomes = [
  "acted",
  "replied",
  "muted",
  "ignored",
] as const;

export const outcomeLabels = ["useful", "not_useful", "unclear"] as const;

export type OutcomeLabel = (typeof outcomeLabels)[number];

export const proactiveMessageKinds = [
  "brief",
  "follow_up",
  "check_in",
  "coaching",
  "goal",
] as const;

export type ProactiveMessageKind = (typeof proactiveMessageKinds)[number];

export const proactiveHoldReasons = ["quiet_hours"] as const;

export const proactiveFoldReasons = [
  "muted",
  "message_budget",
  "cost_budget",
  "token_budget",
  "brief_soon",
] as const;

export const proactiveMuteChanges = ["muted", "unmuted"] as const;

export type ProactiveOutcome = (typeof proactiveOutcomes)[number];

export const reviewAnswers = ["allow", "ask", "refuse"] as const;

export const reviewJobs = [
  "grant_text",
  "lasting_card",
  "private_addition",
] as const;

export type ReviewJob = (typeof reviewJobs)[number];

export const reviewFallbacks = [
  "operator_secret",
  "no_owner_words",
  "over_budget",
  "timed_out",
  "model_failed",
  "invalid_answer",
  "review_failed",
] as const;

export type ReviewFallback = (typeof reviewFallbacks)[number];

export const pendingApprovalStates = [
  "draft",
  "pending",
  "approved",
  "rejected",
  "expired",
  "executed",
  "failed",
  "unconfirmed",
  "asked",
  "withdrawn",
] as const;

export type PendingApprovalState = (typeof pendingApprovalStates)[number];

export const modelTurnTasks = turnModelTasks;

export type ModelTurnTask = (typeof modelTurnTasks)[number];

export const requestPartKinds = [
  "system",
  "tool_definitions",
  "owner_context",
] as const;

export type RequestPartKind = (typeof requestPartKinds)[number];

export const mcpConnectionStates = [
  "authenticating",
  "ready",
  "failed",
  "needs_sign_in",
] as const;

export type McpConnectionState = (typeof mcpConnectionStates)[number];

export const mcpCallStatuses = [
  "done",
  "failed",
  "timed_out",
  "asks_owner",
] as const;

export type McpCallStatus = (typeof mcpCallStatuses)[number];

export const outboxSendStates = [
  "waiting",
  "sending",
  "sent",
  "failed",
  "unconfirmed",
  "cancelled",
] as const;

export type OutboxSendState = (typeof outboxSendStates)[number];

export const webSearchProviders = ["ceramic", "exa", "linkup"] as const;

export type WebSearchProvider = (typeof webSearchProviders)[number];

export const webSearchStatuses = ["ok", "empty", "failed"] as const;

export const webSearchFailureReasons = [
  "timed_out",
  "http_error",
  "request_failed",
  "invalid_response",
  "binding_unavailable",
] as const;

export type WebSearchFailureReason = (typeof webSearchFailureReasons)[number];

export const pageReadStatuses = ["ok", "empty", "failed"] as const;

export type PageReadStatus = (typeof pageReadStatuses)[number];

export const pageReadFailureReasons = [
  "blocked",
  "rate_limited",
  "page_error",
  "timed_out",
  "request_failed",
  "invalid_response",
  "binding_unavailable",
] as const;

export type PageReadFailureReason = (typeof pageReadFailureReasons)[number];
