import { Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { Journal } from "../journal/journal.ts";
import type { Notes } from "../notes/notes.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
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
import type { ProactiveMessages } from "../proactive/proactive-messages.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import type { Schedules } from "../schedule/schedules.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { Burst } from "./burst.ts";
import type { TurnProgress } from "./turn-progress.ts";

interface PreferenceToolsServices {
  readonly preferences: OwnerPreferences["Service"];
  readonly proactiveMessages: ProactiveMessages["Service"];
  readonly schedules: Schedules["Service"];
  readonly journal: Journal["Service"];
  readonly notes: Notes["Service"];
  readonly behavior: BehaviorConfig;
  readonly undos: ChangeUndos["Service"];
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

interface PreferenceToolsScope {
  readonly burst: Option.Option<Burst>;
  readonly eventId: string;
}

export const preferenceToolsOf = (
  {
    preferences,
    proactiveMessages,
    schedules,
    journal,
    notes,
    behavior,
    undos,
    progress,
    redactor,
  }: PreferenceToolsServices,
  { burst, eventId }: PreferenceToolsScope
) => {
  const briefMovingServices = {
    preferences,
    schedules,
    journal,
    undos,
    progress,
    redactor,
    defaultQuietHours: behavior.quietHours,
  };
  return {
    [setTimeZoneToolName]: setTimeZoneTool(briefMovingServices, eventId),
    [quietHoursToolName]: quietHoursTool(briefMovingServices, eventId),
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
      { preferences, notes, proactiveMessages, undos, progress, redactor },
      eventId,
      Option.match(burst, {
        onNone: () => [],
        onSome: (messages) => messages.map((message) => message.eventId),
      })
    ),
  };
};
