import { Context, Effect, Option } from "effect";

import type { CallDraftRequest } from "../approval/draft-insert.ts";
import { Grants } from "../approval/grants.ts";
import { Outbox } from "../approval/outbox.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { jobHoldOf } from "../background-job/job-hold.ts";
import type { JobHoldOf } from "../background-job/job-hold.ts";
import { stopJobForOwner } from "../background-job/job-stop.ts";
import type { StopJobForOwner } from "../background-job/job-stop.ts";
import { startJob } from "../background-job/start-job.ts";
import type { JobRequest } from "../background-job/start-job.ts";
import { steerJobForOwner } from "../background-job/steer-job.ts";
import type { SteerJob } from "../background-job/steer-job.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { BillyPages } from "../billy-page/billy-pages.ts";
import { lookAtPageWith } from "../billy-page/look-at-page.ts";
import { PagePictures } from "../billy-page/page-pictures.ts";
import { refusedLooksOf } from "../billy-page/refused-looks.ts";
import { BrowserTaskQueue } from "../browser-task/browser-task-queue.ts";
import { BrowserEngine } from "../browser/browser-engine.ts";
import { CoachingSignals } from "../coaching/coaching-signals.ts";
import { recordScriptRunReads } from "../code-mode/script-run-reads.ts";
import { ScriptRunner } from "../code-mode/script-runner.ts";
import { ContactDetails } from "../contact-details/contact-details.ts";
import { OwnerCostLimits } from "../cost-limit/owner-cost-limits.ts";
import { Files } from "../file/files.ts";
import { ForgetExecutor } from "../forget/forget-executor.ts";
import { ForgetPlans } from "../forget/forget-plans.ts";
import { repliedJobsOf } from "../form-send/replied-form-cards.ts";
import type { RepliedJobsOf } from "../form-send/replied-form-cards.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { Journal } from "../journal/journal.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { runContainerReads } from "../mcp/mcp-container-reads.ts";
import { McpHubPort } from "../mcp/mcp-hub-contract.ts";
import type { McpRevocation } from "../mcp/mcp-hub-contract.ts";
import { fingerprintedMcpCopiesOf } from "../mcp/mcp-tool-fingerprint.ts";
import type { FingerprintedMcpToolCopy } from "../mcp/mcp-tool-fingerprint.ts";
import { removeMcpConnection } from "../mcp/receive-mcp-copy.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import type { RecordToolCost } from "../model-gateway/usage-ledger.ts";
import { FollowUpHabits } from "../night-review/follow-up-habits.ts";
import { NightReviewStore } from "../night-review/night-review-store.ts";
import { Notes } from "../notes/notes.ts";
import { PageReader } from "../page-read/page-reader.ts";
import { DevicesButtons } from "../pairing/devices-buttons.ts";
import { PairingButtons } from "../pairing/pairing-buttons.ts";
import { PlannedJobs } from "../planned-job/planned-jobs.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { Profile } from "../profile/profile.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import { ChangeUndos } from "../receipt/change-undos.ts";
import { listedChangesPageOf } from "../receipt/listed-changes.ts";
import { Routines } from "../routine/routines.ts";
import { Schedules } from "../schedule/schedules.ts";
import { StoredScripts } from "../stored-script/stored-scripts.ts";
import { styleLearning } from "../style-writer/style-learning.ts";
import { Redactor } from "../tracing/redactor.ts";
import { Triggers } from "../trigger/triggers.ts";
import { WakeReasons } from "../wake-reason/wake-reasons.ts";
import { WebSearch } from "../web-search/web-search.ts";
import { WorkLog } from "../work-log/work-log.ts";
import { AgentStorage } from "./agent-storage.ts";
import { Inbox } from "./inbox.ts";
import { reachedCostLimit } from "./owner-cost-limit-gate.ts";
import { TurnProgress } from "./turn-progress.ts";

const drafting =
  (pendingApprovals: PendingApprovals["Service"]) =>
  (request: CallDraftRequest) =>
    pendingApprovals.draft(request).pipe(Effect.orDie);

const keepReadIdsOfRun = (
  readIds: Map<string, Set<string>>,
  catalogId: string,
  ids: readonly string[]
) => {
  const kept = readIds.get(catalogId) ?? new Set<string>();
  readIds.set(catalogId, kept);
  for (const id of ids) {
    kept.add(id);
  }
};

const mcpSnapshot = Effect.gen(function* mcpSnapshotEffect() {
  const connections = yield* McpConnections;
  const removalServices = Context.empty().pipe(
    Context.add(AgentStorage, yield* AgentStorage),
    Context.add(Journal, yield* Journal),
    Context.add(McpConnections, connections),
    Context.add(Schedules, yield* Schedules)
  );
  const states = new Map(
    (yield* connections.states).map(({ catalogId, state }) => [
      catalogId,
      state,
    ])
  );
  const signIns = yield* connections.signIns;
  const copies = new Map<string, readonly FingerprintedMcpToolCopy[]>();
  for (const catalogId of states.keys()) {
    const tools = yield* connections.tools(catalogId);
    copies.set(
      catalogId,
      yield* Effect.promise(() => fingerprintedMcpCopiesOf(tools))
    );
  }
  const readIds = yield* connections.readIds;
  return {
    catalog: connections.catalog,
    isSetUp: connections.isSetUp,
    states,
    signIns,
    copies,
    readIds,
    earlierStates: new Map(),
    unchangedOwnItems: new Set<string>(),
    ownItemVersionOf: connections.ownItemVersionOf,
    keepOwnItem: connections.keepOwnItem,
    rememberReadIds: (catalogId: string, ids: readonly string[]) =>
      connections.rememberReadIds(catalogId, ids).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            if (states.has(catalogId)) {
              keepReadIdsOfRun(readIds, catalogId, ids);
            }
          })
        )
      ),
    containerReads: runContainerReads(),
    hub: yield* McpHubPort,
    draftServerQuestion: drafting(yield* PendingApprovals),
    requestConnect: connections.requestConnect,
    removeConnection: (catalogId: string, revocation: McpRevocation) =>
      removeMcpConnection(catalogId, revocation).pipe(
        Effect.provideContext(removalServices),
        Effect.tap(() =>
          Effect.sync(() => {
            states.delete(catalogId);
            signIns.delete(catalogId);
            copies.delete(catalogId);
            readIds.delete(catalogId);
          })
        )
      ),
  };
});

export const scriptRunSnapshot = Effect.gen(
  function* scriptRunSnapshotEffect() {
    const ledger = yield* UsageLedger;
    const storage = yield* AgentStorage;
    const costLimitServices = Context.empty().pipe(
      Context.add(OwnerCostLimits, yield* OwnerCostLimits),
      Context.add(UsageLedger, ledger),
      Context.add(OwnerPreferences, yield* OwnerPreferences)
    );
    return {
      runner: yield* ScriptRunner,
      reachedCostLimitOf: (behavior: BehaviorConfig) =>
        reachedCostLimit(behavior).pipe(
          Effect.map(Option.fromNullishOr),
          Effect.provideContext(costLimitServices),
          Effect.orDie
        ),
      recordRunUsage: (eventId: string, costUsd: number) =>
        ledger
          .recordToolCost({ task: "script_run", eventId, costUsd })
          .pipe(Effect.orDie),
      recordRunReads: (recordIds: readonly string[], eventId: string) =>
        recordScriptRunReads(recordIds, eventId).pipe(
          Effect.provideService(AgentStorage, storage),
          Effect.orDie
        ),
    };
  }
);

const jobStarter = Effect.gen(function* jobStarterEffect() {
  const startServices = Context.empty().pipe(
    Context.add(AgentStorage, yield* AgentStorage),
    Context.add(BackgroundJobs, yield* BackgroundJobs),
    Context.add(OwnerPreferences, yield* OwnerPreferences),
    Context.add(UsageLedger, yield* UsageLedger),
    Context.add(WakeReasons, yield* WakeReasons)
  );
  return (request: JobRequest, behavior: BehaviorConfig) =>
    startJob(request, behavior).pipe(Effect.provideContext(startServices));
});

const jobStopper = Effect.map(
  Effect.context<Effect.Services<ReturnType<typeof stopJobForOwner>>>(),
  (stopServices): StopJobForOwner =>
    (behavior, jobId, eventId) =>
      stopJobForOwner(behavior, jobId, eventId).pipe(
        Effect.provideContext(stopServices)
      )
);

const jobSteerer = Effect.map(
  Effect.context<Effect.Services<ReturnType<typeof steerJobForOwner>>>(),
  (steerServices): SteerJob =>
    (jobId, steering) =>
      steerJobForOwner(jobId, steering).pipe(
        Effect.provideContext(steerServices)
      )
);

const jobHoldReader = Effect.map(
  Effect.context<Effect.Services<ReturnType<typeof jobHoldOf>>>(),
  (holdServices): JobHoldOf =>
    (behavior, jobId) =>
      jobHoldOf(behavior, jobId).pipe(Effect.provideContext(holdServices))
);

const repliedJobsReader = Effect.map(
  PendingApprovals,
  (pendingApprovals): RepliedJobsOf =>
    (burst) =>
      repliedJobsOf(burst).pipe(
        Effect.provideService(PendingApprovals, pendingApprovals)
      )
);

export const toolCostRecorder = Effect.map(
  UsageLedger,
  (ledger): RecordToolCost =>
    (cost) =>
      ledger.recordToolCost(cost).pipe(Effect.orDie)
);

export const agentToolServices = Effect.gen(
  function* agentToolServicesEffect() {
    return {
      mcp: yield* mcpSnapshot,
      scriptRuns: yield* scriptRunSnapshot,
      recordToolCost: yield* toolCostRecorder,
      journal: yield* Journal,
      grants: yield* Grants,
      outbox: yield* Outbox,
      forgetPlans: yield* ForgetPlans,
      forgetExecutor: yield* ForgetExecutor,
      files: yield* Files,
      notes: yield* Notes,
      profile: yield* Profile,
      contactDetails: yield* ContactDetails,
      proactiveMessages: yield* ProactiveMessages,
      preferences: yield* OwnerPreferences,
      schedules: yield* Schedules,
      routines: yield* Routines,
      coachingSignals: yield* CoachingSignals,
      undos: yield* ChangeUndos,
      listedChangesPage: listedChangesPageOf((yield* AgentStorage).database),
      nightReview: yield* NightReviewStore,
      followUpHabits: yield* FollowUpHabits,
      goalPlans: yield* GoalPlans,
      plannedJobs: yield* PlannedJobs,
      goalHelps: yield* GoalHelps,
      progress: yield* TurnProgress,
      redactor: yield* Redactor,
      styleLearning: yield* styleLearning,
      webSearch: yield* WebSearch,
      pageReader: yield* PageReader,
      billyPages: yield* BillyPages,
      pagePictures: yield* PagePictures,
      lookAtPage: lookAtPageWith(yield* ModelGateway),
      refusedLooks: refusedLooksOf((yield* AgentStorage).database),
      withdrawProposal: (yield* PendingApprovals).withdraw,
      pairingButtons: yield* PairingButtons,
      devicesButtons: yield* DevicesButtons,
      backgroundJobs: yield* BackgroundJobs,
      browserEngine: yield* BrowserEngine,
      browserTaskQueue: yield* BrowserTaskQueue,
      startJob: yield* jobStarter,
      stopJob: yield* jobStopper,
      steerJob: yield* jobSteerer,
      jobHoldOf: yield* jobHoldReader,
      repliedJobsOf: yield* repliedJobsReader,
      inbox: yield* Inbox,
      triggers: yield* Triggers,
      storedScripts: yield* StoredScripts,
      wakeReasons: yield* WakeReasons,
      workLog: yield* WorkLog,
    };
  }
);
