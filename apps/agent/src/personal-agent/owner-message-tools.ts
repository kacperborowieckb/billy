import { Effect, Option } from "effect";

import { makeProposalTool } from "../approval/make-proposal-tool.ts";
import type { PendingApprovals } from "../approval/pending-approvals.ts";
import {
  makeProposalToolName,
  withdrawProposalToolName,
} from "../approval/proposal-tool-names.ts";
import { withdrawProposalTool } from "../approval/withdraw-proposal-tool.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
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
import type { NoteToolServices } from "../notes/note-tool-services.ts";
import { noteToolsFor } from "../notes/note-tools.ts";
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
import type { ProfileToolServices } from "../profile/profile-tool-services.ts";
import type { Profile } from "../profile/profile.ts";
import {
  updateProfileTool,
  updateProfileToolName,
} from "../profile/update-profile-tool.ts";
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
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { searchWebTool } from "../web-search/search-web-tool.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import type { WebSearch } from "../web-search/web-search.ts";
import { turnEventOf } from "./burst.ts";
import type { Burst } from "./burst.ts";
import { reactTool, reactToolName } from "./react-tool.ts";
import { staySilentTool, staySilentToolName } from "./stay-silent-tool.ts";

export interface OwnerMessageToolServices extends Omit<
  NoteToolServices,
  "ownerTimeZone"
> {
  readonly journal: Journal["Service"];
  readonly profile: Profile["Service"];
  readonly preferences: OwnerPreferences["Service"];
  readonly proactiveMessages: ProactiveMessages["Service"];
  readonly schedules: Schedules["Service"];
  readonly behavior: BehaviorConfig;
  readonly webSearch: WebSearch["Service"];
  readonly withdrawProposal: PendingApprovals["Service"]["withdraw"];
  readonly mcp: Omit<
    McpToolServices,
    "behavior" | "journal" | "progress" | "redactor"
  >;
}

export const scheduleToolServicesOf = (
  {
    schedules,
    preferences,
    notes,
    behavior,
    progress,
    redactor,
  }: Pick<
    OwnerMessageToolServices,
    "behavior" | "notes" | "preferences" | "progress" | "redactor" | "schedules"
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
  progress,
  redactor,
  maxActiveScheduledTasks: behavior.maxActiveScheduledTasks,
  maxActiveAgentSchedules: behavior.maxActiveAgentSchedules,
  turnOrigin,
});

interface ToolScope extends Pick<ProfileToolServices, "addsLearnedStyleRules"> {
  readonly burst: Option.Option<Burst>;
  readonly eventId: string;
}

const callToolsOf = (
  { burst, eventId, addsLearnedStyleRules }: ToolScope,
  {
    journal,
    profile,
    preferences,
    proactiveMessages,
    schedules,
    behavior,
    mcp,
    webSearch,
    withdrawProposal,
    ...noteServices
  }: OwnerMessageToolServices
) => {
  const { progress, redactor } = noteServices;
  const scheduleServices = scheduleToolServicesOf(
    {
      schedules,
      preferences,
      notes: noteServices.notes,
      behavior,
      progress,
      redactor,
    },
    "owner-message"
  );
  const mcpServices: McpToolServices = {
    ...mcp,
    journal,
    progress,
    redactor,
    behavior,
  };
  const noteTools = noteToolsFor(
    { ...noteServices, ownerTimeZone: scheduleServices.ownerTimeZone },
    burst,
    eventId
  );
  return {
    ...noteTools,
    [updateProfileToolName]: updateProfileTool(
      {
        profile,
        progress,
        redactor,
        limits: profileLimitsOf(behavior),
        addsLearnedStyleRules,
      },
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
        progress,
        redactor,
        defaultQuietHours: behavior.quietHours,
      },
      eventId
    ),
    [proactiveMessageBudgetToolName]: proactiveMessageBudgetTool(
      {
        preferences,
        progress,
        redactor,
        defaultSends: behavior.proactiveMessageBudget,
      },
      eventId
    ),
    [setIdentityPresetToolName]: setIdentityPresetTool(
      { preferences, progress, redactor },
      eventId
    ),
    [muteProactiveMessageToolName]: muteProactiveMessageTool(
      {
        preferences,
        notes: noteServices.notes,
        proactiveMessages,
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
    [findMcpToolsToolName]: findMcpToolsTool(mcpServices, eventId),
    [callMcpToolToolName]: callMcpToolTool(mcpServices, eventId),
    [connectMcpServerToolName]: connectMcpServerTool(mcpServices, eventId),
    [disconnectMcpConnectionToolName]: disconnectMcpConnectionTool(
      mcpServices,
      eventId
    ),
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

export const sideSessionProposalTool = (
  services: OwnerMessageToolServices,
  eventId: string
) =>
  makeProposalTool(
    callToolsOf(
      { burst: Option.none(), eventId, addsLearnedStyleRules: false },
      services
    )
  );

export const mainConversationTools = (
  scope: ToolScope,
  services: OwnerMessageToolServices
) => {
  const callTools = callToolsOf(scope, services);
  return {
    ...callTools,
    [makeProposalToolName]: makeProposalTool(callTools),
    [staySilentToolName]: staySilentTool,
    [reactToolName]: reactTool,
  };
};

export const ownerMessageTools = (
  burst: Burst,
  services: OwnerMessageToolServices,
  eventId = turnEventOf(burst).eventId
) =>
  mainConversationTools(
    { burst: Option.some(burst), eventId, addsLearnedStyleRules: true },
    services
  );
