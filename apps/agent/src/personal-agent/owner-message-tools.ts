import { Option } from "effect";

import { askForGrantToolName } from "../approval/ask-for-grant-tool-name.ts";
import { askForGrantTool } from "../approval/ask-for-grant-tool.ts";
import { listGrantsToolName } from "../approval/list-grants-tool-name.ts";
import { listGrantsTool } from "../approval/list-grants-tool.ts";
import { makeProposalTool } from "../approval/make-proposal-tool.ts";
import {
  makeProposalToolName,
  withdrawProposalToolName,
} from "../approval/proposal-tool-names.ts";
import { withdrawProposalTool } from "../approval/withdraw-proposal-tool.ts";
import { listBackgroundJobsToolName } from "../background-job/list-background-jobs-tool-name.ts";
import { listBackgroundJobsTool } from "../background-job/list-background-jobs-tool.ts";
import { messageBackgroundJobToolName } from "../background-job/message-background-job-tool-name.ts";
import { messageBackgroundJobTool } from "../background-job/message-background-job-tool.ts";
import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import { startBackgroundJobTool } from "../background-job/start-background-job-tool.ts";
import { fileToolsFor } from "../file/file-tools.ts";
import {
  forgetPreviewTool,
  forgetPreviewToolName,
} from "../forget/forget-preview-tool.ts";
import { goalPlanToolName } from "../goal-plan/goal-plan-tool-name.ts";
import { goalPlanTool } from "../goal-plan/goal-plan-tool.ts";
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
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { listMemoryChangesToolName } from "../night-review/list-memory-changes-tool-name.ts";
import { noteToolsFor } from "../notes/note-tools.ts";
import {
  endOnboardingTopicTool,
  endOnboardingTopicToolName,
} from "../onboarding/end-onboarding-topic-tool.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { readPageTool } from "../page-read/read-page-tool.ts";
import { connectPhoneToolName } from "../pairing/connect-phone-tool-name.ts";
import { connectPhoneTool } from "../pairing/connect-phone-tool.ts";
import { showDevicesToolName } from "../pairing/show-devices-tool-name.ts";
import { showDevicesTool } from "../pairing/show-devices-tool.ts";
import { profileLimitsOf } from "../profile/profile-limits.ts";
import {
  updateProfileTool,
  updateProfileToolName,
} from "../profile/update-profile-tool.ts";
import {
  undoReceiptItemTool,
  undoReceiptItemToolName,
} from "../receipt/undo-receipt-item-tool.ts";
import { routineToolsOf } from "../routine/routine-tools.ts";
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
import {
  setScheduleTool,
  setScheduleToolName,
} from "../schedule/set-schedule-tool.ts";
import { learnStyleToolName } from "../style-writer/learn-style-tool-name.ts";
import { learnStyleTool } from "../style-writer/learn-style-tool.ts";
import { searchWebTool } from "../web-search/search-web-tool.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import { ownerWordsOfBurst, trustLevelOfBurst, turnEventOf } from "./burst.ts";
import type { Burst } from "./burst.ts";
import { mcpToolServicesOf } from "./mcp-tool-services-of.ts";
import { memoryChangesToolOf } from "./memory-changes-tool-of.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";
import { preferenceToolsOf } from "./preference-tools-of.ts";
import { reactTool, reactToolName } from "./react-tool.ts";
import { runScriptToolOf } from "./run-script-tool-of.ts";
import { scheduleToolServicesOf } from "./schedule-tool-services-of.ts";
import { staySilentTool, staySilentToolName } from "./stay-silent-tool.ts";
import { storedScriptsToolOf } from "./stored-scripts-tool-of.ts";
import { triggersToolOf } from "./triggers-tool-of.ts";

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
    pageReader,
    recordToolCost,
    withdrawProposal,
    forgetPlans: _forgetPlans,
    forgetExecutor: _forgetExecutor,
    backgroundJobs: _backgroundJobs,
    triggers: _triggers,
    grants: _grants,
    outbox,
    files,
    nightReview: _nightReview,
    followUpHabits,
    goalPlans,
    goalHelps,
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
        goalPlans,
        goalHelps,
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
        followUpHabits,
        goalPlans,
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
      { webSearch, recordToolCost, journal, behavior, progress, redactor },
      eventId
    ),
    [readPageToolName]: readPageTool(
      { pageReader, recordToolCost, journal, behavior, progress, redactor },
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
    goalPlans,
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
    goalPlans,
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
    ...storedScriptsToolOf(scope, services),
    [goalPlanToolName]: goalPlanTool(
      {
        ...services,
        ownerTimeZone: scheduleToolServicesOf(services, "owner-message")
          .ownerTimeZone,
      },
      scope.burst,
      scope.eventId
    ),
    [listMemoryChangesToolName]: memoryChangesToolOf(scope.eventId, services),
    [listGrantsToolName]: listGrantsTool({
      grants: services.grants,
      catalog: services.mcp.catalog,
      eventId: scope.eventId,
      progress: services.progress,
      redactor: services.redactor,
    }),
    [askForGrantToolName]: askForGrantTool({
      grants: services.grants,
      mcp: mcpToolServicesOf(services),
      burst: scope.burst,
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
