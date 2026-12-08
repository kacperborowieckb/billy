import { Effect, Option } from "effect";

import { makeProposalTool } from "../approval/make-proposal-tool.ts";
import type { PendingApprovals } from "../approval/pending-approvals.ts";
import {
  makeProposalToolName,
  withdrawProposalToolName,
} from "../approval/proposal-tool-names.ts";
import { withdrawProposalTool } from "../approval/withdraw-proposal-tool.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { CoachingSignals } from "../coaching/coaching-signals.ts";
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
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import {
  proactiveMessageBudgetTool,
  proactiveMessageBudgetToolName,
} from "../preferences/proactive-message-budget-tool.ts";
import {
  quietHoursTool,
  quietHoursToolName,
} from "../preferences/quiet-hours-tool.ts";
import {
  setIdentityPresetTool,
  setIdentityPresetToolName,
} from "../preferences/set-identity-preset-tool.ts";
import {
  setTimeZoneTool,
  setTimeZoneToolName,
} from "../preferences/set-time-zone-tool.ts";
import {
  muteProactiveMessageTool,
  muteProactiveMessageToolName,
} from "../proactive/mute-proactive-message-tool.ts";
import { mutedAmong } from "../proactive/muted-open-loops.ts";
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
import type { ScheduleToolServices } from "../schedule/schedule-tool-services.ts";
import type { Schedules } from "../schedule/schedules.ts";
import {
  setScheduleTool,
  setScheduleToolName,
} from "../schedule/set-schedule-tool.ts";
import { learnStyleToolName } from "../style-writer/learn-style-tool-name.ts";
import { learnStyleTool } from "../style-writer/learn-style-tool.ts";
import type { StyleLearning } from "../style-writer/style-learning.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { searchWebTool } from "../web-search/search-web-tool.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import type { WebSearch } from "../web-search/web-search.ts";
import { trustLevelOfBurst, turnEventOf } from "./burst.ts";
import type { Burst } from "./burst.ts";
import { mcpToolServicesOf } from "./mcp-tool-services-of.ts";
import { reactTool, reactToolName } from "./react-tool.ts";
import { staySilentTool, staySilentToolName } from "./stay-silent-tool.ts";

export interface OwnerMessageToolServices
  extends Omit<NoteToolServices, "ownerTimeZone">, OwnerProofButtonServices {
  readonly journal: Journal["Service"];
  readonly forgetPlans: ForgetPlans["Service"];
  readonly forgetExecutor: ForgetExecutor["Service"];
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
  readonly mcp: Omit<
    McpToolServices,
    "behavior" | "journal" | "ownerTimeZone" | "progress" | "redactor"
  >;
}

export const scheduleToolServicesOf = (
  {
    schedules,
    preferences,
    notes,
    behavior,
    undos,
    progress,
    redactor,
  }: Pick<
    OwnerMessageToolServices,
    | "behavior"
    | "notes"
    | "preferences"
    | "progress"
    | "redactor"
    | "schedules"
    | "undos"
  >,
  turnOrigin: ScheduleToolServices["turnOrigin"]
): ScheduleToolServices => ({
  schedules,
  notes,
  ownerTimeZone: ownerTimeZone(behavior).pipe(
    Effect.provideService(OwnerPreferences, preferences),
    Effect.orDie
  ),
  mutedAmong: (noteIds) => mutedAmong({ preferences, notes }, noteIds),
  undos,
  progress,
  redactor,
  maxActiveScheduledTasks: behavior.maxActiveScheduledTasks,
  maxActiveAgentSchedules: behavior.maxActiveAgentSchedules,
  turnOrigin,
});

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
    webSearch,
    withdrawProposal,
    forgetPlans: _forgetPlans,
    forgetExecutor: _forgetExecutor,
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
  });
  const noteTools = noteToolsFor(
    { ...noteServices, ownerTimeZone: scheduleServices.ownerTimeZone },
    burst,
    eventId
  );
  return {
    ...noteTools,
    [endOnboardingTopicToolName]: endOnboardingTopicTool(
      { journal, progress, redactor },
      eventId
    ),
    [updateProfileToolName]: updateProfileTool(
      { profile, progress, redactor, limits: profileLimitsOf(behavior) },
      eventId
    ),
    [setTimeZoneToolName]: setTimeZoneTool(
      {
        preferences,
        schedules,
        journal,
        progress,
        redactor,
        defaultQuietHours: behavior.quietHours,
      },
      eventId
    ),
    [quietHoursToolName]: quietHoursTool(
      {
        preferences,
        schedules,
        journal,
        undos,
        progress,
        redactor,
        defaultQuietHours: behavior.quietHours,
      },
      eventId
    ),
    [proactiveMessageBudgetToolName]: proactiveMessageBudgetTool(
      {
        preferences,
        undos,
        progress,
        redactor,
        defaultSends: behavior.proactiveMessageBudget,
      },
      eventId
    ),
    [setIdentityPresetToolName]: setIdentityPresetTool(
      { preferences, undos, progress, redactor },
      eventId
    ),
    [muteProactiveMessageToolName]: muteProactiveMessageTool(
      {
        preferences,
        notes: noteServices.notes,
        proactiveMessages,
        undos,
        progress,
        redactor,
      },
      eventId,
      Option.match(burst, {
        onNone: () => [],
        onSome: (messages) => messages.map((message) => message.eventId),
      })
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
      eventId
    ),
    [undoReceiptItemToolName]: undoReceiptItemTool(
      {
        undos,
        schedules,
        notes: noteServices.notes,
        preferences,
        profile,
        routines,
        journal,
        ownerTimeZone: scheduleServices.ownerTimeZone,
        defaultQuietHours: behavior.quietHours,
        maxActiveScheduledTasks: behavior.maxActiveScheduledTasks,
        maxActiveAgentSchedules: behavior.maxActiveAgentSchedules,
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
  { forgetPlans, progress, redactor }: OwnerMessageToolServices
) => ({
  [forgetPreviewToolName]: forgetPreviewTool({
    forgetPlans,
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
  };
  return tools;
};

export const ownerMessageTools = (
  burst: Burst,
  services: OwnerMessageToolServices,
  eventId = turnEventOf(burst).eventId
) =>
  mainConversationTools(
    { burst: Option.some(burst), answeredBurst: Option.some(burst), eventId },
    services
  );
