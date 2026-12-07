import { Option, Schema } from "effect";

import { CoachingLevelSchema } from "../coaching/coaching-level.ts";
import { CoachingSignalKindSchema } from "../coaching/coaching-signal.ts";
import { IdentityPresetSchema } from "../preferences/identity-preset.ts";
import { proactiveMessageBudgetToolName } from "../preferences/proactive-message-budget-tool.ts";
import { ProactiveMessageBudgetSchema } from "../preferences/proactive-message-budget.ts";
import { quietHoursToolName } from "../preferences/quiet-hours-tool.ts";
import { setIdentityPresetToolName } from "../preferences/set-identity-preset-tool.ts";
import { muteProactiveMessageToolName } from "../proactive/mute-proactive-message-tool.ts";
import { ProactiveMutesSchema } from "../proactive/proactive-mutes.ts";
import { changeRoutineToolName } from "../routine/routine-tool-names.ts";
import { cancelScheduleToolName } from "../schedule/cancel-schedule-tool.ts";
import { learnStyleToolName } from "../style-writer/learn-style-tool-name.ts";
import { QuietHoursSchema, quietHoursText } from "../time/quiet-hours.ts";
import type { UndoInverse } from "./undo-inverse.ts";

type PreferenceInverse = Extract<UndoInverse, { _tag: "RestorePreference" }>;

type PreferenceKey = PreferenceInverse["key"];

export interface ReversedChangeWords {
  readonly tool: string;
  readonly change: string;
  readonly undo: string;
}

const preferenceTools = {
  quiet_hours: quietHoursToolName,
  proactive_message_budget: proactiveMessageBudgetToolName,
  identity_preset: setIdentityPresetToolName,
  muted_proactive_messages: muteProactiveMessageToolName,
  coaching_level: changeRoutineToolName,
  muted_coaching_signals: changeRoutineToolName,
} as const satisfies Record<PreferenceKey, string>;

const preferenceLabels = {
  quiet_hours: "Quiet Hours",
  proactive_message_budget: "Budget",
  identity_preset: "Identity Preset",
  muted_proactive_messages: "Mute",
  coaching_level: "Coaching Level",
  muted_coaching_signals: "Coaching mutes",
} as const satisfies Record<PreferenceKey, string>;

const noEarlierValueText = "the default";

const decodeQuietHours = Schema.decodeUnknownOption(
  Schema.fromJsonString(QuietHoursSchema)
);

const decodeMutes = Schema.decodeUnknownOption(
  Schema.fromJsonString(ProactiveMutesSchema)
);

const decodeBudget = Schema.decodeUnknownOption(
  Schema.fromJsonString(ProactiveMessageBudgetSchema)
);

const decodeIdentityPreset = Schema.decodeUnknownOption(
  Schema.fromJsonString(IdentityPresetSchema)
);

const decodeCoachingLevel = Schema.decodeUnknownOption(
  Schema.fromJsonString(CoachingLevelSchema)
);

const decodeCoachingMutes = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(CoachingSignalKindSchema))
);

const countedText = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

const preferenceValueText = (key: PreferenceKey, stored: string) => {
  switch (key) {
    case "quiet_hours": {
      return decodeQuietHours(stored).pipe(Option.map(quietHoursText));
    }
    case "muted_proactive_messages": {
      return decodeMutes(stored).pipe(
        Option.map(
          ({ openLoopIds, kinds }) =>
            `${countedText(openLoopIds.length, "muted Open Loop", "muted Open Loops")} and ${countedText(kinds.length, "muted kind", "muted kinds")}`
        )
      );
    }
    case "proactive_message_budget": {
      return decodeBudget(stored).pipe(Option.map(String));
    }
    case "identity_preset": {
      return decodeIdentityPreset(stored);
    }
    case "coaching_level": {
      return decodeCoachingLevel(stored);
    }
    case "muted_coaching_signals": {
      return decodeCoachingMutes(stored).pipe(
        Option.map((kinds) => (kinds.length === 0 ? "none" : kinds.join(", ")))
      );
    }
    default: {
      return key satisfies never;
    }
  }
};

const preferenceWordsOf = ({
  key,
  earlier,
  after,
}: PreferenceInverse): ReversedChangeWords => {
  const label = preferenceLabels[key];
  const afterText = Option.getOrElse(
    preferenceValueText(key, after.value),
    () => "a value that changed"
  );
  const earlierText =
    earlier === undefined
      ? noEarlierValueText
      : Option.getOrElse(
          preferenceValueText(key, earlier.value),
          () => "an earlier value"
        );
  return {
    tool: preferenceTools[key],
    change: `${label} changed from ${earlierText} to ${afterText}`,
    undo: `${label} ${afterText} → ${earlierText}`,
  };
};

export const reversedChangeWordsOf = (
  inverse: UndoInverse
): ReversedChangeWords => {
  switch (inverse._tag) {
    case "CancelSchedule": {
      return {
        tool: "set_schedule",
        change: "A Schedule was set",
        undo: "cancel the Schedule that was set",
      };
    }
    case "RestoreSchedule": {
      return {
        tool: cancelScheduleToolName,
        change: `A ${inverse.kind} was cancelled`,
        undo: `put the ${inverse.kind} back`,
      };
    }
    case "ReopenOpenLoop": {
      return {
        tool: "close_open_loop",
        change: `An Open Loop was closed with the reason ${inverse.closed.reason}`,
        undo: "open the Open Loop again",
      };
    }
    case "RestorePreference": {
      return preferenceWordsOf(inverse);
    }
    case "DeleteRoutine": {
      return {
        tool: changeRoutineToolName,
        change: "A Routine was set up with a check-in",
        undo: "remove the Routine and cancel its check-in",
      };
    }
    case "RestoreRoutine": {
      return {
        tool: changeRoutineToolName,
        change: `A Routine was changed, paused, held, or resumed to version ${inverse.version}`,
        undo: `put the Routine back as it was in version ${inverse.earlier.version}`,
      };
    }
    case "RestoreStyleRules": {
      return {
        tool: learnStyleToolName,
        change: `Style rules changed: ${countedText(inverse.removedAgain.length, "rule", "rules")} added and ${countedText(inverse.putBack.length, "rule", "rules")} removed`,
        undo: `remove ${countedText(inverse.removedAgain.length, "Style rule", "Style rules")} and put back ${countedText(inverse.putBack.length, "Style rule", "Style rules")}`,
      };
    }
    default: {
      return inverse satisfies never;
    }
  }
};

export const undoApprovalSummaryOf = (inverse: UndoInverse) =>
  `Undo: ${reversedChangeWordsOf(inverse).undo}`;
