import { Layer } from "effect";
import type { Effect } from "effect";

import { Grants } from "../approval/grants.ts";
import { Outbox } from "../approval/outbox.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { ProposalActionRuns } from "../approval/proposal-action-runs.ts";
import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { InstanceDeleteRetry } from "../background-job/instance-delete-retry.ts";
import { JobWorkflows } from "../background-job/job-workflows.ts";
import type { JobWorkflowBinding } from "../background-job/job-workflows.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { BillyPages } from "../billy-page/billy-pages.ts";
import { BrowserTaskQueue } from "../browser-task/browser-task-queue.ts";
import type { StayAwake } from "../browser-task/browser-task-queue.ts";
import { CoachingSignals } from "../coaching/coaching-signals.ts";
import { ScriptRunner } from "../code-mode/script-runner.ts";
import type { ScriptSandbox } from "../code-mode/script-runner.ts";
import { ContactDetails } from "../contact-details/contact-details.ts";
import { OwnerCostLimits } from "../cost-limit/owner-cost-limits.ts";
import { DeviceSockets } from "../display-transcript/device-sockets.ts";
import { DisplayTranscript } from "../display-transcript/display-transcript.ts";
import { FileObjects } from "../file/file-objects.ts";
import type { FileBucket } from "../file/file-objects.ts";
import { Files } from "../file/files.ts";
import { ForgetExecutor } from "../forget/forget-executor.ts";
import { ForgetPlans } from "../forget/forget-plans.ts";
import { ForgetSteps } from "../forget/forget-steps.ts";
import type { ForgetStep } from "../forget/forget-steps.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { Journal } from "../journal/journal.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import type { OperatorClients } from "../mcp/mcp-operator-clients.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { FollowUpHabits } from "../night-review/follow-up-habits.ts";
import { NightReviewStore } from "../night-review/night-review-store.ts";
import { ProfileQuestions } from "../night-review/profile-questions.ts";
import { Notes } from "../notes/notes.ts";
import type { OwnerId } from "../owner-id.ts";
import { DevicesButtons } from "../pairing/devices-buttons.ts";
import { PairingButtons } from "../pairing/pairing-buttons.ts";
import { PlannedJobs } from "../planned-job/planned-jobs.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { Profile } from "../profile/profile.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import { QuietLooks } from "../quiet-look/quiet-looks.ts";
import { ChangeUndos } from "../receipt/change-undos.ts";
import { UndoMessages } from "../receipt/undo-messages.ts";
import { ReminderChecks } from "../reminder-check/reminder-checks.ts";
import { Routines } from "../routine/routines.ts";
import { Schedules } from "../schedule/schedules.ts";
import type { AlarmClock } from "../schedule/schedules.ts";
import { StoredScripts } from "../stored-script/stored-scripts.ts";
import type { TraceRetention } from "../tracing/trace-retention.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import { Triggers } from "../trigger/triggers.ts";
import { WakeReasons } from "../wake-reason/wake-reasons.ts";
import { WorkLog } from "../work-log/work-log.ts";
import { AgentStorage } from "./agent-storage.ts";
import { burstWaitOf } from "./burst-wait.ts";
import { StoredFormLimits } from "./conversation-stubs.ts";
import { Conversation } from "./conversation.ts";
import { Inbox } from "./inbox.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";
import { PrefixCacheSessions } from "./prefix-cache.ts";
import { TurnProgress } from "./turn-progress.ts";
import type { TurnServices } from "./turn-services-type.ts";

export interface AgentSettings {
  readonly clock: AlarmClock;
  readonly behavior: () => BehaviorConfig;
  readonly traceRetentionRetryNotBefore: () => TraceRetention["retryNotBefore"];
  readonly mcpCatalog: () => McpCatalog;
  readonly operatorClients: OperatorClients;
  readonly forgetSteps: () => readonly ForgetStep[];
  readonly destroyComputer: () => Promise<void>;
  readonly fileBucket: () => FileBucket;
  readonly scriptSandbox: () => ScriptSandbox;
  readonly jobWorkflows: () => JobWorkflowBinding;
  readonly notifyDevices: DeviceSockets["Service"]["notify"];
  readonly stayAwake: StayAwake;
}

export const personalAgentLayer = (
  storage: DurableObjectStorage,
  ownerId: OwnerId,
  {
    clock,
    behavior,
    traceRetentionRetryNotBefore,
    mcpCatalog,
    operatorClients,
    forgetSteps,
    destroyComputer,
    fileBucket,
    scriptSandbox,
    jobWorkflows,
    notifyDevices,
    stayAwake,
  }: AgentSettings
) => {
  const journal = Journal.layer(ownerId);
  const instanceDeleteRetry = InstanceDeleteRetry.layer;
  const pendingApprovals = PendingApprovals.layer.pipe(Layer.provide(journal));
  const schedules = Schedules.layer(ownerId, clock, {
    burstWait: () => burstWaitOf(behavior()),
    traceRetention: () => ({
      days: behavior().traceRetentionDays,
      retryNotBefore: traceRetentionRetryNotBefore(),
    }),
    endedJobDeleteDelayMillis: () =>
      behavior().endedJobInstanceDeleteDelayMillis,
    reminderCheckLeadMillis: () => behavior().reminderCheckLeadMillis,
  }).pipe(Layer.provide(Layer.merge(journal, instanceDeleteRetry)));
  const forgetPlans = ForgetPlans.layer.pipe(
    Layer.provide(Layer.merge(journal, pendingApprovals))
  );
  const grants = Grants.layer.pipe(Layer.provide(journal));
  const outbox = Outbox.layer.pipe(
    Layer.provide(Layer.mergeAll(journal, grants, schedules))
  );
  const inbox = Inbox.layer.pipe(
    Layer.provide(Layer.merge(journal, TurnProgress.layer))
  );
  const fileObjects = FileObjects.layer(ownerId, fileBucket);
  const files = Files.layer(ownerId).pipe(Layer.provide(fileObjects));
  const backgroundJobs = BackgroundJobs.layer(ownerId, behavior).pipe(
    Layer.provide(
      Layer.mergeAll(
        JobWorkflows.layer(jobWorkflows),
        files,
        instanceDeleteRetry,
        UsageLedger.layer(ownerId)
      )
    )
  );
  const browserTaskQueue = BrowserTaskQueue.layer(stayAwake);
  const forgetSteppedLayer = ForgetSteps.layer(
    destroyComputer,
    forgetSteps
  ).pipe(
    Layer.provide(Layer.mergeAll(fileObjects, backgroundJobs, browserTaskQueue))
  );
  const forgetExecutor = ForgetExecutor.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        journal,
        schedules,
        forgetPlans,
        forgetSteppedLayer,
        TurnProgress.layer,
        DisplayTranscript.layer,
        DeviceSockets.layer(notifyDevices)
      )
    )
  );
  const profile = Layer.provide(Profile.layer(ownerId), journal);
  const contactDetails = Layer.provide(ContactDetails.layer(ownerId), journal);
  const preferences = OwnerPreferences.layer.pipe(Layer.provide(journal));
  return Layer.mergeAll(
    schedules,
    backgroundJobs,
    browserTaskQueue,
    Routines.layer.pipe(Layer.provide(schedules)),
    CoachingSignals.layer,
    forgetSteppedLayer,
    forgetExecutor,
    files,
    BillyPages.layer(ownerId).pipe(Layer.provide(files)),
    inbox,
    Triggers.layer(ownerId).pipe(Layer.provide(inbox)),
    StoredScripts.layer(ownerId),
    journal,
    Notes.layer(ownerId).pipe(Layer.provide(journal)),
    profile,
    contactDetails,
    preferences,
    ProactiveMessages.layer.pipe(Layer.provide([journal, preferences])),
    pendingApprovals,
    grants,
    outbox,
    forgetPlans,
    ProposalActionRuns.layer.pipe(Layer.provide(journal)),
    Conversation.layer,
    PrefixCacheSessions.layer,
    StoredFormLimits.layer(behavior),
    OwnerChannelConversation.layer,
    McpConnections.layer(mcpCatalog, operatorClients),
    PairingButtons.layer,
    DevicesButtons.layer,
    TurnProgress.layer,
    ChangeUndos.layer,
    UndoMessages.layer,
    NightReviewStore.layer.pipe(Layer.provide(ChangeUndos.layer)),
    FollowUpHabits.layer,
    ReminderChecks.layer,
    GoalPlans.layer(ownerId).pipe(Layer.provide(journal)),
    PlannedJobs.layer.pipe(Layer.provide(schedules)),
    GoalHelps.layer,
    QuietLooks.layer,
    WakeReasons.layer,
    WorkLog.layer,
    ProfileQuestions.layer.pipe(Layer.provide([journal, profile])),
    OwnerCostLimits.layer,
    UsageLedger.layer(ownerId),
    TurnTraces.layer(ownerId),
    DisplayTranscript.layer,
    DeviceSockets.layer(notifyDevices),
    ScriptRunner.layer(scriptSandbox)
  ).pipe(Layer.provideMerge(AgentStorage.layer(storage)));
};

export type PersonalAgentServices = Layer.Success<
  ReturnType<typeof personalAgentLayer>
>;

export type AgentWork = Effect.Effect<
  void,
  unknown,
  PersonalAgentServices | Layer.Success<TurnServices>
>;
