import { Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { GoalPlans } from "../goal-plan/goal-plans.ts";
import type { Journal } from "../journal/journal.ts";
import type { Notes } from "../notes/notes.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { ProactiveMessages } from "../proactive/proactive-messages.ts";
import type { GoalHelps } from "../quiet-look/goal-helps.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import type { Schedules } from "../schedule/schedules.ts";
import { settingsToolName } from "../settings/settings-names.ts";
import { settingsTool } from "../settings/settings-tool.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { Burst } from "./burst.ts";
import type { TurnProgress } from "./turn-progress.ts";

interface PreferenceToolsServices {
  readonly preferences: OwnerPreferences["Service"];
  readonly proactiveMessages: ProactiveMessages["Service"];
  readonly schedules: Schedules["Service"];
  readonly journal: Journal["Service"];
  readonly notes: Notes["Service"];
  readonly goalPlans: GoalPlans["Service"];
  readonly goalHelps: GoalHelps["Service"];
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
    goalPlans,
    goalHelps,
    behavior,
    undos,
    progress,
    redactor,
  }: PreferenceToolsServices,
  { burst, eventId }: PreferenceToolsScope
) => ({
  [settingsToolName]: settingsTool({
    eventId,
    preferences,
    proactiveMessages,
    schedules,
    journal,
    notes,
    goalPlans,
    goalHelps,
    undos,
    progress,
    redactor,
    defaultQuietHours: behavior.quietHours,
    defaultSends: behavior.proactiveMessageBudget,
    ownerMessageEventIds: Option.match(burst, {
      onNone: () => [],
      onSome: (messages) => messages.map((message) => message.eventId),
    }),
  }),
});
