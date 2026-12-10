import { Option } from "effect";

import type { Grants } from "../approval/grants.ts";
import { listGrantsToolName } from "../approval/list-grants-tool-name.ts";
import { listGrantsTool } from "../approval/list-grants-tool.ts";
import { makeProposalTool } from "../approval/make-proposal-tool.ts";
import type { Outbox } from "../approval/outbox.ts";
import type { PendingApprovals } from "../approval/pending-approvals.ts";
import {
  makeProposalToolName,
  withdrawProposalToolName,
} from "../approval/proposal-tool-names.ts";
import { withdrawProposalTool } from "../approval/withdraw-proposal-tool.ts";
import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import { listBackgroundJobsToolName } from "../background-job/list-background-jobs-tool-name.ts";
import { listBackgroundJobsTool } from "../background-job/list-background-jobs-tool.ts";
import { messageBackgroundJobToolName } from "../background-job/message-background-job-tool-name.ts";
import { messageBackgroundJobTool } from "../background-job/message-background-job-tool.ts";
import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import { startBackgroundJobTool } from "../background-job/start-background-job-tool.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { CoachingSignals } from "../coaching/coaching-signals.ts";
import { fileToolsFor } from "../file/file-tools.ts";
import type { Files } from "../file/files.ts";
import type { ForgetExecutor } from "../forget/forget-executor.ts";
import type { ForgetPlans } from "../forget/forget-plans.ts";
import {
  forgetPreviewTool,
  forgetPreviewToolName,
} from "../forget/forget-preview-tool.ts";
import type { Journal } from "../journal/journal.ts";
import { callMcpToolTool } from "../mcp/call-mcp-tool-tool.ts";
import { connectMcpServerTool } from "../mcp/connect-mcp-server-tool.ts";
import { disconnectMcpConnectionTool } from "../mcp/disconnect-mcp-connection-tool.ts";
import { findMcpToolsTool } from "../mcp/find-mcp-tools-tool.ts";
import {
  callMcpToolToolName,
  connectMcpServerToolName,
  disconnectMcpConnectionToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { NoteToolServices } from "../notes/note-tool-services.ts";
import { noteToolsFor } from "../notes/note-tools.ts";
import {
  endOnboardingTopicTool,
  endOnboardingTopicToolName,
} from "../onboarding/end-onboarding-topic-tool.ts";
import { connectPhoneToolName } from "../pairing/connect-phone-tool-name.ts";
import { connectPhoneTool } from "../pairing/connect-phone-tool.ts";
import type { OwnerProofButtonServices } from "../pairing/pairing-buttons.ts";
import { showDevicesToolName } from "../pairing/show-devices-tool-name.ts";
import { showDevicesTool } from "../pairing/show-devices-tool.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { profileLimitsOf } from "../profile/profile-limits.ts";
import type { Profile } from "../profile/profile.ts";
import {
  updateProfileTool,
  updateProfileToolName,
} from "../profile/update-profile-tool.ts";
import {
  undoReceiptItemTool,
  undoReceiptItemToolName,
} from "../receipt/undo-receipt-item-tool.ts";
import { routineToolsOf } from "../routine/routine-tools.ts";
import type { Routines } from "../routine/routines.ts";
import {
  cancelScheduleTool,
  cancelScheduleToolName,
} from "../schedule/cancel-schedule-tool.ts";
import {
  changeScheduleTool,
  changeScheduleToolName,
} from "../schedule/change-schedule-tool.ts";
import {
  listSchedulesTool,
  listSchedulesToolName,
} from "../schedule/list-schedules-tool.ts";
import type { Schedules } from "../schedule/schedules.ts";
import {
  setScheduleTool,
  setScheduleToolName,
} from "../schedule/set-schedule-tool.ts";
import { learnStyleToolName } from "../style-writer/learn-style-tool-name.ts";
import { learnStyleTool } from "../style-writer/learn-style-tool.ts";
import type { StyleLearning } from "../style-writer/style-learning.ts";
import type { Triggers } from "../trigger/triggers.ts";
import { searchWebTool } from "../web-search/search-web-tool.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import type { WebSearch } from "../web-search/web-search.ts";
import { ownerWordsOfBurst, trustLevelOfBurst, turnEventOf } from "./burst.ts";
import type { Burst } from "./burst.ts";
import { mcpToolServicesOf } from "./mcp-tool-services-of.ts";
import { preferenceToolsOf } from "./preference-tools-of.ts";
import { reactTool, reactToolName } from "./react-tool.ts";
import { runScriptToolOf } from "./run-script-tool-of.ts";
import type { ScriptRunServices } from "./run-script-tool-of.ts";
import { scheduleToolServicesOf } from "./schedule-tool-services-of.ts";
import { staySilentTool, staySilentToolName } from "./stay-silent-tool.ts";
import { triggersToolOf } from "./triggers-tool-of.ts";

export interface OwnerMessageToolServices
  extends Omit<NoteToolServices, "ownerTimeZone">, OwnerProofButtonServices {
  readonly journal: Journal["Service"];
  readonly grants: Grants["Service"];
  readonly outbox: Outbox["Service"];
  readonly forgetPlans: ForgetPlans["Service"];
  readonly forgetExecutor: ForgetExecutor["Service"];
  readonly files: Files["Service"];
  readonly profile: Profile["Service"];
  readonly preferences: OwnerPreferences["Service"];
  readonly proactiveMessages: ProactiveMessages["Service"];
  readonly schedules: Schedules["Service"];
  readonly routines: Routines["Service"];
  readonly coachingSignals: CoachingSignals["Service"];
  readonly behavior: BehaviorConfig;
  readonly styleLearning: StyleLearning;
  readonly webSearch: WebSearch["Service"];
  readonly withdrawProposal: PendingApprovals["Service"]["withdraw"];
  readonly scriptRuns: ScriptRunServices;
  readonly backgroundJobs: BackgroundJobs["Service"];
  readonly triggers: Triggers["Service"];
  readonly mcp: Omit<
    McpToolServices,
    | "behavior"
    | "journal"
    | "ownerTimeZone"
    | "progress"
    | "queueSend"
    | "recordUndo"
    | "redactor"
  >;
}

interface ToolScope {
  readonly burst: Option.Option<Burst>;
  readonly eventId: string;
}

interface MainConversationScope extends ToolScope {
  readonly answeredBurst: Option.Option<Burst>;
}

const callToolsOf = (
  { burst, eventId }: ToolScope,
  {
    journal,
    profile,
    preferences,
    proactiveMessages,
    schedules,
    routines,
    coachingSignals,
    behavior,
    mcp,
    styleLearning: _styleLearning,
    scriptRuns: _scriptRuns,
    webSearch,
    withdrawProposal,
    forgetPlans: _forgetPlans,
    forgetExecutor: _forgetExecutor,
    backgroundJobs: _backgroundJobs,
    triggers: _triggers,
    grants: _grants,
    outbox,
    files,
    ...noteServices
  }: OwnerMessageToolServices
) => {
  const { progress, redactor, undos } = noteServices;
  const scheduleServices = scheduleToolServicesOf(
    {
      schedules,
      preferences,
      notes: noteServices.notes,
      behavior,
      undos,
      progress,
      redactor,
    },
    "owner-message"
  );
  const mcpServices = mcpToolServicesOf({
    mcp,
    journal,
    progress,
    redactor,
    behavior,
    preferences,
    undos,
    outbox,
  });
  const noteTools = noteToolsFor(
    { ...noteServices, ownerTimeZone: scheduleServices.ownerTimeZone },
    burst,
    eventId
  );
  return {
    ...noteTools,
    ...fileToolsFor(
      {
        files,
        ownerTimeZone: scheduleServices.ownerTimeZone,
        progress,
        redactor,
      },
      eventId
    ),
    [endOnboardingTopicToolName]: endOnboardingTopicTool(
      { journal, progress, redactor },
      eventId
    ),
    [updateProfileToolName]: updateProfileTool(
      {
        profile,
        undos,
        progress,
        redactor,
        limits: profileLimitsOf(behavior),
      },
      eventId
    ),
    ...preferenceToolsOf(
      {
        preferences,
        proactiveMessages,
        schedules,
        journal,
        notes: noteServices.notes,
        behavior,
        undos,
        progress,
        redactor,
      },
      { burst, eventId }
    ),
    [setScheduleToolName]: setScheduleTool(scheduleServices, eventId),
    [listSchedulesToolName]: listSchedulesTool(scheduleServices, eventId),
    [changeScheduleToolName]: changeScheduleTool(scheduleServices, eventId),
    [cancelScheduleToolName]: cancelScheduleTool(scheduleServices, eventId),
    ...routineToolsOf(
      {
        routines,
        coaching: { preferences, signals: coachingSignals },
        undos,
        progress,
        redactor,
        ownerTimeZone: scheduleServices.ownerTimeZone,
      },
      eventId,
      Option.exists(
        burst,
        (messages) => ownerWordsOfBurst(messages) !== undefined
      )
    ),
    [undoReceiptItemToolName]: undoReceiptItemTool(
      {
        undos,
        schedules,
        notes: noteServices.notes,
        preferences,
        profile,
        profileLimits: profileLimitsOf(behavior),
        routines,
        journal,
        ownerTimeZone: scheduleServices.ownerTimeZone,
        defaultQuietHours: behavior.quietHours,
        maxActiveScheduledTasks: behavior.maxActiveScheduledTasks,
        maxActiveAgentSchedules: behavior.maxActiveAgentSchedules,
        mcp: mcpServices,
        progress,
        redactor,
      },
      eventId
    ),
    [findMcpToolsToolName]: findMcpToolsTool(mcpServices, eventId),
    [callMcpToolToolName]: callMcpToolTool(mcpServices, eventId),
    [connectMcpServerToolName]: connectMcpServerTool(mcpServices, eventId),
    [disconnectMcpConnectionToolName]: disconnectMcpConnectionTool(
      mcpServices,
      eventId
    ),
    [connectPhoneToolName]: connectPhoneTool(noteServices, eventId),
    [showDevicesToolName]: showDevicesTool(noteServices, eventId),
    [searchWebToolName]: searchWebTool(
      { webSearch, journal, behavior, progress, redactor },
      eventId
    ),
    [withdrawProposalToolName]: withdrawProposalTool(
      { withdrawProposal, progress, redactor },
      eventId
    ),
  };
};

const offerableToolsOf = ({
  [undoReceiptItemToolName]: _undo,
  [endOnboardingTopicToolName]: _endTopic,
  [connectPhoneToolName]: _connectPhone,
  [showDevicesToolName]: _showDevices,
  ...tools
}: AgentTools): AgentTools => tools;

export const sideSessionProposalTool = (
  services: OwnerMessageToolServices,
  eventId: string
) =>
  makeProposalTool(
    offerableToolsOf(callToolsOf({ burst: Option.none(), eventId }, services))
  );

const burstEventIdsOf = ([first, ...rest]: Burst): readonly [
  string,
  ...string[],
] => [first.eventId, ...rest.map((message) => message.eventId)];

const forgetToolOf = (
  { answeredBurst, eventId }: MainConversationScope,
  {
    forgetPlans,
    files,
    notes,
    profile,
    routines,
    triggers,
    progress,
    redactor,
  }: OwnerMessageToolServices
) => ({
  [forgetPreviewToolName]: forgetPreviewTool({
    forgetPlans,
    files,
    notes,
    profile,
    routines,
    triggers,
    inOwnerMessageTurn: Option.exists(
      answeredBurst,
      (burst) => trustLevelOfBurst(burst) === "owner"
    ),
    eventId,
    progress,
    redactor,
  }),
});

export const mainConversationTools = (
  { answeredBurst, ...scope }: MainConversationScope,
  services: OwnerMessageToolServices
) => {
  const callTools = callToolsOf(scope, services);
  const tools: AgentTools = {
    ...callTools,
    [learnStyleToolName]: learnStyleTool(
      {
        learning: services.styleLearning,
        progress: services.progress,
        redactor: services.redactor,
      },
      {
        eventId: scope.eventId,
        burstEventIds: answeredBurst.pipe(Option.map(burstEventIdsOf)),
        behavior: services.behavior,
        localToolNames: () => new Set(Object.keys(tools)),
      }
    ),
    [makeProposalToolName]: makeProposalTool(offerableToolsOf(callTools)),
    [staySilentToolName]: staySilentTool,
    [reactToolName]: reactTool,
    ...forgetToolOf({ answeredBurst, ...scope }, services),
    ...runScriptToolOf(scope.eventId, services),
    ...triggersToolOf(scope, services),
    [listGrantsToolName]: listGrantsTool({
      grants: services.grants,
      catalog: services.mcp.catalog,
      eventId: scope.eventId,
      progress: services.progress,
      redactor: services.redactor,
    }),
  };
  return tools;
};

export const ownerMessageTools = (
  burst: Burst,
  services: OwnerMessageToolServices,
  eventId = turnEventOf(burst).eventId
): AgentTools => ({
  ...mainConversationTools(
    { burst: Option.some(burst), answeredBurst: Option.some(burst), eventId },
    services
  ),
  [startBackgroundJobToolName]: startBackgroundJobTool(
    services,
    burst,
    eventId
  ),
  [listBackgroundJobsToolName]: listBackgroundJobsTool({
    backgroundJobs: services.backgroundJobs,
    eventId,
    progress: services.progress,
    redactor: services.redactor,
  }),
  [messageBackgroundJobToolName]: messageBackgroundJobTool(
    services,
    burst,
    eventId
  ),
});
