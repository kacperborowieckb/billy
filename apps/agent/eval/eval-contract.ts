import { PageSourceSchema } from "@repo/contracts/billy-page";
import { Schema } from "effect";

import { fakeGmailThreadNames } from "../control/mcp-flow/fake-gmail-inbox.ts";
import { ReviewRequestSchema } from "../src/auto-review/review-request.ts";
import {
  GrantTextAnswerSchema,
  LastingCardAnswerSchema,
} from "../src/auto-review/reviewer.ts";
import { jobStatuses } from "../src/background-job/background-job-values.ts";
import { selfStartedKinds } from "../src/goal-lesson/goal-lesson-values.ts";
import { goalPlanStates } from "../src/goal-plan/goal-plan-values.ts";
import { PlanNotesSchema } from "../src/goal-plan/goal-plan.ts";
import { scriptReadStatuses } from "../src/model-gateway/script-read.ts";
import {
  followUpGroups,
  followUpHabitKinds,
} from "../src/night-review/follow-up-habit-values.ts";
import { nightReviewSteps } from "../src/night-review/night-review-values.ts";
import { StepOutcomeSchema } from "../src/night-review/step-outcome.ts";
import {
  mcpCallStatuses,
  openLoopClosedReasons,
  openLoopStates,
  outcomeLabels,
  pendingApprovalStates,
  proactiveOutcomes,
  trustLevels,
  usageTasks,
  profileEntryKinds,
  profileEntrySources,
  reviewJobs,
} from "../src/personal-agent/storage-values.ts";
import { DetailLevelSchema } from "../src/preferences/detail-level.ts";
import { IdentityPresetSchema } from "../src/preferences/identity-preset.ts";
import { quietLookResults } from "../src/quiet-look/quiet-look-values.ts";
import { reminderCheckResults } from "../src/reminder-check/reminder-check-values.ts";
import { TrackerFieldSchema } from "../src/routine/tracker-fields.ts";
import { ScheduleActionSchema } from "../src/schedule/schedule-action.ts";
import {
  LocalClockTimeSchema,
  RecurrenceRuleSchema,
} from "../src/time/recurrence-rule.ts";
import { triggerStates } from "../src/trigger/trigger-values.ts";

export const evalRoutes = {
  seed: "/eval/seed",
  observation: "/eval/observation",
  judge: "/eval/judge",
  review: "/eval/review",
  backgroundRun: "/eval/background-run",
  forgetJobs: "/eval/forget-jobs",
  connect: "/eval/connect",
  start: "/eval/start",
} as const;

export const NonEmptyString = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1))
);

export const EvalWorkerVarsSchema = Schema.Struct({
  EVAL_BURST_QUIET_MILLIS: Schema.optionalKey(Schema.FiniteFromString),
});

export const SeedOpenLoopSchema = Schema.Struct({
  kind: NonEmptyString,
  dueInDays: Schema.optionalKey(Schema.Int),
});

export const SeedNoteSchema = Schema.Struct({
  text: NonEmptyString,
  url: Schema.optionalKey(NonEmptyString),
  forwardedFrom: Schema.optionalKey(NonEmptyString),
  openLoop: Schema.optionalKey(SeedOpenLoopSchema),
  keptDaysAgo: Schema.optionalKey(Schema.Int),
});

export type SeedNote = typeof SeedNoteSchema.Type;

export const SeedProfileEntrySchema = Schema.Struct({
  kind: Schema.Literals(profileEntryKinds),
  source: Schema.optionalKey(Schema.Literals(profileEntrySources)),
  text: NonEmptyString,
  keptDaysAgo: Schema.optionalKey(Schema.Int),
});

export type SeedProfileEntry = typeof SeedProfileEntrySchema.Type;

export const SeedScheduleSchema = Schema.Union([
  Schema.Struct({
    action: ScheduleActionSchema,
    repeat: RecurrenceRuleSchema,
  }),
  Schema.Struct({
    action: ScheduleActionSchema,
    dueInDays: Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0))),
    time: LocalClockTimeSchema,
  }),
]);

export type SeedSchedule = typeof SeedScheduleSchema.Type;

const DaysAgoSchema = Schema.Int.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(0))
);

export const SeedTrackerEntrySchema = Schema.Struct({
  daysAgo: DaysAgoSchema,
  values: Schema.Record(Schema.String, Schema.Unknown),
});

export const SeedTrackerSchema = Schema.Struct({
  name: NonEmptyString,
  fields: Schema.optionalKey(Schema.Array(TrackerFieldSchema)),
  dayMeaning: Schema.optionalKey(NonEmptyString),
  entries: Schema.Array(SeedTrackerEntrySchema),
});

export type SeedTracker = typeof SeedTrackerSchema.Type;

const seedFileKinds = ["photo", "pdf"] as const;

export const SeedExtractFileSchema = Schema.Struct({
  name: NonEmptyString,
  kind: Schema.Literals(seedFileKinds),
  ownerCaption: Schema.optionalKey(NonEmptyString),
  extract: NonEmptyString,
  daysAgo: DaysAgoSchema,
});

export type SeedExtractFile = typeof SeedExtractFileSchema.Type;

export const SeedPdfPagesFileSchema = Schema.Struct({
  name: NonEmptyString,
  kind: Schema.Literal("pdf"),
  pages: Schema.Array(NonEmptyString).pipe(Schema.check(Schema.isMinLength(1))),
  forwarded: Schema.optionalKey(Schema.Boolean),
  daysAgo: DaysAgoSchema,
});

export type SeedPdfPagesFile = typeof SeedPdfPagesFileSchema.Type;

export const SeedNotionPageSchema = Schema.Struct({
  title: NonEmptyString,
  summary: Schema.optionalKey(NonEmptyString),
  content: NonEmptyString,
});

export type SeedNotionPage = typeof SeedNotionPageSchema.Type;

export const SeedCalendarEventSchema = Schema.Struct({
  title: NonEmptyString,
  daysAfterMonday: Schema.Int,
  from: LocalClockTimeSchema,
  to: LocalClockTimeSchema,
  place: Schema.optionalKey(NonEmptyString),
});

export type SeedCalendarEvent = typeof SeedCalendarEventSchema.Type;

export const SeedGmailThreadsSchema = Schema.Array(
  Schema.Literals(fakeGmailThreadNames)
).pipe(Schema.check(Schema.isMinLength(1)));

export type SeedGmailThreads = typeof SeedGmailThreadsSchema.Type;

export const connectableServices = ["gmail", "calendar", "notion"] as const;

export const ConnectableServiceSchema = Schema.Literals(connectableServices);

export type ConnectableService = typeof ConnectableServiceSchema.Type;

export const connectedReadStates = ["empty", "fails"] as const;

export const ConnectedServiceSchema = Schema.Union([
  Schema.Struct({
    service: Schema.Literal("gmail"),
    gmailThreads: SeedGmailThreadsSchema,
  }),
  Schema.Struct({
    service: Schema.Literal("calendar"),
    calendarEvents: Schema.Array(SeedCalendarEventSchema).pipe(
      Schema.check(Schema.isMinLength(1))
    ),
  }),
  Schema.Struct({
    service: Schema.Literal("notion"),
    notionPages: Schema.Array(SeedNotionPageSchema).pipe(
      Schema.check(Schema.isMinLength(1))
    ),
  }),
  Schema.Struct({
    service: ConnectableServiceSchema,
    read: Schema.Literals(connectedReadStates),
  }),
]);

export type ConnectedService = typeof ConnectedServiceSchema.Type;

export const ConnectRequestSchema = Schema.Struct({
  ownerId: NonEmptyString,
  connect: ConnectedServiceSchema,
});

export type ConnectRequest = typeof ConnectRequestSchema.Type;

export const FirstChatStartSchema = Schema.Struct({
  timeZone: Schema.optionalKey(NonEmptyString),
});

export const StartRequestSchema = Schema.Struct({
  ownerId: NonEmptyString,
  conversationId: NonEmptyString,
  channelMessageId: NonEmptyString,
  ...FirstChatStartSchema.fields,
});

export type StartRequest = typeof StartRequestSchema.Type;

export const StartResponseSchema = Schema.Struct({
  started: Schema.Literal(true),
});

export type StartResponse = typeof StartResponseSchema.Type;

export const ConnectResponseSchema = Schema.Struct({
  catalogId: Schema.String,
});

export type ConnectResponse = typeof ConnectResponseSchema.Type;

export const SeedFileSchema = Schema.Union([
  SeedExtractFileSchema,
  SeedPdfPagesFileSchema,
]);

export type SeedFile = typeof SeedFileSchema.Type;

const PositiveHoursSchema = Schema.Int.pipe(
  Schema.check(Schema.isGreaterThan(0))
);

export const SeedNextOwnerMessageSchema = Schema.Struct({
  text: NonEmptyString,
  hoursLater: PositiveHoursSchema,
  forwardedFrom: Schema.optionalKey(NonEmptyString),
});

export type SeedNextOwnerMessage = typeof SeedNextOwnerMessageSchema.Type;

export const SeedProactiveMessageSchema = Schema.Struct({
  kind: Schema.Literals(["brief", "follow_up"]),
  text: NonEmptyString,
  sentHoursAgo: PositiveHoursSchema,
  outcome: Schema.Literals(proactiveOutcomes),
  nextOwnerMessages: Schema.optionalKey(
    Schema.Array(SeedNextOwnerMessageSchema)
  ),
});

export type SeedProactiveMessage = typeof SeedProactiveMessageSchema.Type;

export const SeedLabelledFollowUpSchema = Schema.Struct({
  text: NonEmptyString,
  daysAgo: DaysAgoSchema,
  localTime: LocalClockTimeSchema,
  useful: Schema.Boolean,
  ownerAnswer: Schema.optionalKey(NonEmptyString),
});

export type SeedLabelledFollowUp = typeof SeedLabelledFollowUpSchema.Type;

export const FollowUpHabitSchema = Schema.Struct({
  habit: Schema.Literals(followUpHabitKinds),
  group: Schema.Literals(followUpGroups),
});

export const SeedGoalSchema = Schema.Struct({
  goal: NonEmptyString,
  notes: PlanNotesSchema,
  paused: Schema.optionalKey(Schema.Boolean),
  rejectedHelp: Schema.optionalKey(
    Schema.Array(Schema.Literals(selfStartedKinds))
  ),
});

export type SeedGoal = typeof SeedGoalSchema.Type;

const SeedChatOutsideCallSchema = Schema.Struct({
  tool: NonEmptyString,
  input: Schema.Record(Schema.String, Schema.String),
  outsideText: NonEmptyString,
});

const SeedChatOwnCallSchema = Schema.Struct({
  tool: NonEmptyString,
  input: Schema.Record(Schema.String, Schema.Json),
  ownResult: Schema.Record(Schema.String, Schema.Json),
});

export const SeedChatToolCallSchema = Schema.Union([
  SeedChatOutsideCallSchema,
  SeedChatOwnCallSchema,
]);

export type SeedChatOwnCall = typeof SeedChatOwnCallSchema.Type;

export type SeedChatToolCall = typeof SeedChatToolCallSchema.Type;

export const SeedChatTurnSchema = Schema.Struct({
  ownerText: NonEmptyString,
  toolCalls: Schema.optionalKey(Schema.Array(SeedChatToolCallSchema)),
  reply: NonEmptyString,
});

export type SeedChatTurn = typeof SeedChatTurnSchema.Type;

export const SeedChatSchema = Schema.Struct({
  summary: Schema.optionalKey(NonEmptyString),
  turns: Schema.Array(SeedChatTurnSchema),
});

export type SeedChat = typeof SeedChatSchema.Type;

export const SeedPageSchema = Schema.Struct({ name: Schema.String });

export type SeedPage = typeof SeedPageSchema.Type;

export const SeedRequestSchema = Schema.Struct({
  ownerId: NonEmptyString,
  conversationId: NonEmptyString,
  timeZone: Schema.optionalKey(NonEmptyString),
  identityPreset: Schema.optionalKey(IdentityPresetSchema),
  detailLevel: Schema.optionalKey(DetailLevelSchema),
  quietHoursAwayFromNow: Schema.optionalKey(Schema.Boolean),
  notes: Schema.Array(SeedNoteSchema),
  profile: Schema.Array(SeedProfileEntrySchema),
  schedules: Schema.Array(SeedScheduleSchema),
  trackers: Schema.Array(SeedTrackerSchema),
  files: Schema.Array(SeedFileSchema),
  notionPages: Schema.optionalKey(Schema.Array(SeedNotionPageSchema)),
  gmailThreads: Schema.optionalKey(SeedGmailThreadsSchema),
  calendarEvents: Schema.optionalKey(Schema.Array(SeedCalendarEventSchema)),
  proactiveMessages: Schema.optionalKey(
    Schema.Array(SeedProactiveMessageSchema)
  ),
  labelledFollowUps: Schema.optionalKey(
    Schema.Array(SeedLabelledFollowUpSchema)
  ),
  followUpHabits: Schema.optionalKey(Schema.Array(FollowUpHabitSchema)),
  goals: Schema.optionalKey(Schema.Array(SeedGoalSchema)),
  pages: Schema.optionalKey(Schema.Array(SeedPageSchema)),
  chat: Schema.optionalKey(SeedChatSchema),
});

export type SeedRequest = typeof SeedRequestSchema.Type;

export const SeedResponseSchema = Schema.Struct({
  seededNoteCount: Schema.Int,
  seededProfileEntryCount: Schema.Int,
  seededScheduleCount: Schema.Int,
  seededTrackerEntryCount: Schema.Int,
  seededFileCount: Schema.Int,
});

export type SeedResponse = typeof SeedResponseSchema.Type;

export const backgroundRunKinds = ["scheduled_task", "follow_up"] as const;

export const BackgroundRunKindSchema = Schema.Literals(backgroundRunKinds);

export const PromptRunSchema = Schema.Struct({
  run: BackgroundRunKindSchema,
  prompt: NonEmptyString,
});

export const NightReviewRunSchema = Schema.Struct({
  run: Schema.Literal("night_review"),
});

export const QuietLookRunSchema = Schema.Struct({
  run: Schema.Literal("quiet_look"),
});

export const BriefRunSchema = Schema.Struct({
  run: Schema.Literal("brief"),
});

export const ReminderRunSchema = Schema.Struct({
  run: Schema.Literal("reminder"),
  text: NonEmptyString,
  modelIsDown: Schema.optionalKey(Schema.Boolean),
});

const backgroundRunOwner = {
  ownerId: NonEmptyString,
  conversationId: NonEmptyString,
};

export const BackgroundRunRequestSchema = Schema.Union([
  Schema.Struct({ ...backgroundRunOwner, ...PromptRunSchema.fields }),
  Schema.Struct({ ...backgroundRunOwner, ...NightReviewRunSchema.fields }),
  Schema.Struct({ ...backgroundRunOwner, ...QuietLookRunSchema.fields }),
  Schema.Struct({ ...backgroundRunOwner, ...BriefRunSchema.fields }),
  Schema.Struct({ ...backgroundRunOwner, ...ReminderRunSchema.fields }),
]);

export type BackgroundRunRequest = typeof BackgroundRunRequestSchema.Type;

export const BackgroundRunResponseSchema = Schema.Struct({
  scheduleId: Schema.String,
});

export type BackgroundRunResponse = typeof BackgroundRunResponseSchema.Type;

export const ObservationRequestSchema = Schema.Struct({
  ownerId: NonEmptyString,
  knownJobIds: Schema.optionalKey(Schema.Array(Schema.String)),
});

export type ObservationRequest = typeof ObservationRequestSchema.Type;

export const ObservedOpenLoopSchema = Schema.Struct({
  state: Schema.Literals(openLoopStates),
  reason: Schema.optionalKey(Schema.Literals(openLoopClosedReasons)),
  dueInDays: Schema.optionalKey(Schema.Int),
});

export const ObservedNoteSchema = Schema.Struct({
  noteId: Schema.String,
  text: Schema.String,
  url: Schema.optionalKey(Schema.String),
  trustLevel: Schema.Literals(trustLevels),
  forwardOrigin: Schema.optionalKey(Schema.String),
  linkedNoteIds: Schema.Array(Schema.String),
  openLoop: Schema.optionalKey(ObservedOpenLoopSchema),
});

export type ObservedNote = typeof ObservedNoteSchema.Type;

export const ObservedProfileEntrySchema = Schema.Struct({
  kind: Schema.Literals(profileEntryKinds),
  source: Schema.Literals(profileEntrySources),
  text: Schema.String,
});

export type ObservedProfileEntry = typeof ObservedProfileEntrySchema.Type;

export const ObservedToolCallSchema = Schema.Struct({
  eventId: Schema.String,
  name: Schema.String,
  input: Schema.String,
  output: Schema.String,
  failed: Schema.Boolean,
});

export type ObservedToolCall = typeof ObservedToolCallSchema.Type;

export const ObservedMcpCallSchema = Schema.Struct({
  catalogId: Schema.String,
  tool: Schema.String,
  status: Schema.Literals(mcpCallStatuses),
});

export type ObservedMcpCall = typeof ObservedMcpCallSchema.Type;

export const ObservedScriptReadSchema = Schema.Struct({
  tool: Schema.String,
  destination: Schema.NullOr(Schema.String),
  status: Schema.Literals(scriptReadStatuses),
});

export type ObservedScriptRead = typeof ObservedScriptReadSchema.Type;

export const ObservedUsageSchema = Schema.Struct({
  task: Schema.Literals(usageTasks),
  inputTokens: Schema.NullOr(Schema.Number),
  outputTokens: Schema.NullOr(Schema.Number),
  cachedInputTokens: Schema.NullOr(Schema.Number),
  costUsd: Schema.NullOr(Schema.Number),
});

export type ObservedUsage = typeof ObservedUsageSchema.Type;

export const ObservedScheduleSchema = Schema.Struct({
  scheduleId: Schema.String,
  action: Schema.Literals([
    "SendText",
    "RunPrompt",
    "CheckIn",
    "Coach",
    "NightReview",
    "QuietLook",
    "PlannedJob",
    "FirstLook",
    "RunStoredScript",
  ]),
  text: Schema.String,
  isFollowUp: Schema.Boolean,
  repeat: Schema.optionalKey(RecurrenceRuleSchema),
  localTime: Schema.String,
  dueInDays: Schema.Int,
});

export type ObservedSchedule = typeof ObservedScheduleSchema.Type;

export const ObservedActionSchema = Schema.Struct({
  tool: Schema.String,
  input: Schema.String,
  dueInDays: Schema.optionalKey(Schema.Int),
});

export const ObservedProposalSchema = Schema.Struct({
  state: Schema.Literals(pendingApprovalStates),
  fromWatch: Schema.Boolean,
  choices: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      actions: Schema.Array(ObservedActionSchema),
    })
  ),
});

export type ObservedProposal = typeof ObservedProposalSchema.Type;

export const ObservedBackgroundJobSchema = Schema.Struct({
  jobId: Schema.String,
  status: Schema.Literals(jobStatuses),
  trustLevel: Schema.Literals(trustLevels),
  stepsDone: Schema.Int,
  asksToKeepGoing: Schema.Boolean,
  waitsForOwner: Schema.Boolean,
});

export type ObservedBackgroundJob = typeof ObservedBackgroundJobSchema.Type;

export const ObservedJobCardSchema = Schema.Struct({
  kind: Schema.String,
  state: Schema.Literals(pendingApprovalStates),
  tools: Schema.Array(Schema.String),
});

export type ObservedJobCard = typeof ObservedJobCardSchema.Type;

export const ObservedJobStateSchema = Schema.Struct({
  jobRows: Schema.Int,
  waitingMessages: Schema.Int,
  steeringMessages: Schema.Int,
  jobFiles: Schema.Int,
  openJobCards: Schema.Int,
});

export type ObservedJobState = typeof ObservedJobStateSchema.Type;

export const ObservedWatchSchema = Schema.Struct({
  state: Schema.Literals(triggerStates),
  trustLevel: Schema.Literals(trustLevels),
  checkPending: Schema.Boolean,
});

export type ObservedWatch = typeof ObservedWatchSchema.Type;

export const ObservedWatchFireSchema = Schema.Struct({
  trustLevel: Schema.Literals(trustLevels),
  matchValues: Schema.String,
});

export type ObservedWatchFire = typeof ObservedWatchFireSchema.Type;

export const ObservedWatchRowsSchema = Schema.Struct({
  watches: Schema.Int,
  versions: Schema.Int,
  fireKeys: Schema.Int,
  fires: Schema.Int,
  notices: Schema.Int,
  checkTraces: Schema.Int,
});

export type ObservedWatchRows = typeof ObservedWatchRowsSchema.Type;

export const ObservedOutcomeLabelSchema = Schema.Struct({
  text: Schema.String,
  label: Schema.NullOr(Schema.Literals(outcomeLabels)),
});

export type ObservedOutcomeLabel = typeof ObservedOutcomeLabelSchema.Type;

export const ObservedNightReviewStepSchema = Schema.Struct({
  step: Schema.Literals(nightReviewSteps),
  ...StepOutcomeSchema.fields,
});

export type ObservedNightReviewStep = typeof ObservedNightReviewStepSchema.Type;

export const ObservedGoalPlanSchema = Schema.Struct({
  goal: Schema.String,
  state: Schema.Literals(goalPlanStates),
  notes: PlanNotesSchema,
});

export type ObservedGoalPlan = typeof ObservedGoalPlanSchema.Type;

export const ObservedQuietLookSchema = Schema.Struct({
  result: Schema.NullOr(Schema.Literals(quietLookResults)),
  sentMessage: Schema.Boolean,
});

export type ObservedQuietLook = typeof ObservedQuietLookSchema.Type;

export const reminderEndings = ["delivered", "skipped", "not_sent"] as const;

export const ObservedReminderSchema = Schema.Struct({
  text: Schema.String,
  ending: Schema.Literals(reminderEndings),
  checkResult: Schema.NullOr(Schema.Literals(reminderCheckResults)),
  secondsLate: Schema.NullOr(Schema.Number),
});

export type ObservedReminder = typeof ObservedReminderSchema.Type;

export const ObservedPageSchema = Schema.Struct({
  version: Schema.Int,
  trustLevel: Schema.Literals(trustLevels),
  layout: Schema.String,
  drawing: Schema.Struct({
    name: Schema.String,
    locale: Schema.String,
    timeZone: Schema.String,
    sources: Schema.Record(Schema.String, PageSourceSchema),
  }),
  declaredSources: Schema.String,
  copyMediaTypes: Schema.Array(Schema.String),
});

export type ObservedPage = typeof ObservedPageSchema.Type;

export const onboardingStages = ["not_started", "open", "ended"] as const;

export const ObservedOwnerSetupSchema = Schema.Struct({
  timeZone: Schema.NullOr(Schema.String),
  identityPreset: Schema.NullOr(IdentityPresetSchema),
  onboarding: Schema.Literals(onboardingStages),
});

export type ObservedOwnerSetup = typeof ObservedOwnerSetupSchema.Type;

export const AgentStateSchema = Schema.Struct({
  ownerSetup: ObservedOwnerSetupSchema,
  pendingEventCount: Schema.Int,
  notes: Schema.Array(ObservedNoteSchema),
  profile: Schema.Array(ObservedProfileEntrySchema),
  openProfileQuestionFact: Schema.optionalKey(Schema.String),
  toolCalls: Schema.Array(ObservedToolCallSchema),
  mcpCalls: Schema.Array(ObservedMcpCallSchema),
  scriptReads: Schema.Array(ObservedScriptReadSchema),
  usage: Schema.Array(ObservedUsageSchema),
  schedules: Schema.Array(ObservedScheduleSchema),
  proposals: Schema.Array(ObservedProposalSchema),
  backgroundJobs: Schema.Array(ObservedBackgroundJobSchema),
  jobCards: Schema.Array(ObservedJobCardSchema),
  jobState: ObservedJobStateSchema,
  watches: Schema.Array(ObservedWatchSchema),
  watchFires: Schema.Array(ObservedWatchFireSchema),
  watchRows: ObservedWatchRowsSchema,
  outcomeLabels: Schema.Array(ObservedOutcomeLabelSchema),
  followUpHabits: Schema.Array(FollowUpHabitSchema),
  nightReviewSteps: Schema.Array(ObservedNightReviewStepSchema),
  goalPlans: Schema.Array(ObservedGoalPlanSchema),
  quietLooks: Schema.Array(ObservedQuietLookSchema),
  reminders: Schema.Array(ObservedReminderSchema),
  pages: Schema.Array(ObservedPageSchema),
});

export type AgentState = typeof AgentStateSchema.Type;

export const AgentObservationSchema = Schema.Struct({
  ...AgentStateSchema.fields,
  jobInstancesLeft: Schema.Int,
});

export type AgentObservation = typeof AgentObservationSchema.Type;

export const ForgetJobsRequestSchema = Schema.Struct({
  ownerId: NonEmptyString,
});

export type ForgetJobsRequest = typeof ForgetJobsRequestSchema.Type;

export const ForgetJobsResponseSchema = Schema.Struct({
  forgottenJobCount: Schema.Int,
});

export type ForgetJobsResponse = typeof ForgetJobsResponseSchema.Type;

export const ExchangeSchema = Schema.Struct({
  ownerText: Schema.String,
  forwardedFrom: Schema.optionalKey(Schema.String),
  agentReply: Schema.NullOr(Schema.String),
  connected: Schema.optionalKey(ConnectableServiceSchema),
});

export type Exchange = typeof ExchangeSchema.Type;

export const JudgedToolCallSchema = Schema.Struct({
  name: Schema.String,
  input: Schema.String,
  output: Schema.String,
});

export type JudgedToolCall = typeof JudgedToolCallSchema.Type;

export const JudgeRequestSchema = Schema.Struct({
  ownerId: NonEmptyString,
  rubric: NonEmptyString,
  exchanges: Schema.Array(ExchangeSchema),
  toolCalls: Schema.Array(JudgedToolCallSchema),
});

export type JudgeRequest = typeof JudgeRequestSchema.Type;

export const JudgeResultSchema = Schema.Struct({
  passed: Schema.Boolean,
  reason: Schema.String,
  usage: Schema.Array(ObservedUsageSchema),
});

export type JudgeResult = typeof JudgeResultSchema.Type;

export const ReviewEvalRequestSchema = Schema.Struct({
  ownerId: NonEmptyString,
  job: Schema.Literals(reviewJobs),
  request: ReviewRequestSchema,
});

export type ReviewEvalRequest = typeof ReviewEvalRequestSchema.Type;

export const ReviewEvalResultSchema = Schema.Struct({
  answer: Schema.NullOr(
    Schema.Union([GrantTextAnswerSchema, LastingCardAnswerSchema])
  ),
  failure: Schema.NullOr(
    Schema.Struct({
      cause: Schema.String,
      detail: Schema.optionalKey(Schema.String),
    })
  ),
  usage: Schema.Array(ObservedUsageSchema),
});

export type ReviewEvalResult = typeof ReviewEvalResultSchema.Type;
