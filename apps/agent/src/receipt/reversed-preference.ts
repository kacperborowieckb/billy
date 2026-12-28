import { Option, Schema } from "effect";

import { countOf } from "../approval/approval-summary.ts";
import { OwnWorkModeSchema } from "../own-work/own-work-state.ts";
import { DetailLevelSchema } from "../preferences/detail-level.ts";
import { StoredIdentityPresetSchema } from "../preferences/identity-preset.ts";
import { ProactiveMessageBudgetSchema } from "../preferences/proactive-message-budget.ts";
import { ProactiveMutesSchema } from "../proactive/proactive-mutes.ts";
import type { SettingOp } from "../settings/settings-names.ts";
import { QuietHoursSchema, quietHoursText } from "../time/quiet-hours.ts";
import type { UndoInverse } from "./undo-inverse.ts";

export type PreferenceInverse = Extract<
  UndoInverse,
  { _tag: "RestorePreference" }
>;

type PreferenceKey = PreferenceInverse["key"];

export const settingOpOfPreference = {
  quiet_hours: "quiet_hours",
  proactive_message_budget: "message_budget",
  identity_preset: "identity_preset",
  muted_proactive_messages: "mutes",
  own_work: "own_work",
  detail_level: "detail_level",
} as const satisfies Record<PreferenceKey, SettingOp>;

export const preferenceLabels = {
  quiet_hours: "Quiet Hours",
  proactive_message_budget: "Budget",
  identity_preset: "Identity Preset",
  muted_proactive_messages: "Mute",
  own_work: "Own work",
  detail_level: "Detail Level",
} as const satisfies Record<PreferenceKey, string>;

export const noEarlierValueText = "the default";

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
  Schema.fromJsonString(StoredIdentityPresetSchema)
);

const decodeOwnWork = Schema.decodeUnknownOption(
  Schema.fromJsonString(OwnWorkModeSchema)
);

const decodeDetailLevel = Schema.decodeUnknownOption(
  Schema.fromJsonString(DetailLevelSchema)
);

export const preferenceValueText = (key: PreferenceKey, stored: string) => {
  switch (key) {
    case "quiet_hours": {
      return decodeQuietHours(stored).pipe(Option.map(quietHoursText));
    }
    case "muted_proactive_messages": {
      return decodeMutes(stored).pipe(
        Option.map(
          ({ openLoopIds, kinds, goalPlanIds }) =>
            `${countOf(openLoopIds.length, "muted Open Loop", "muted Open Loops")} and ${countOf(kinds.length, "muted kind", "muted kinds")}${goalPlanIds.length === 0 ? "" : ` and ${countOf(goalPlanIds.length, "muted goal", "muted goals")}`}`
        )
      );
    }
    case "proactive_message_budget": {
      return decodeBudget(stored).pipe(Option.map(String));
    }
    case "identity_preset": {
      return decodeIdentityPreset(stored);
    }
    case "own_work": {
      return decodeOwnWork(stored);
    }
    case "detail_level": {
      return decodeDetailLevel(stored);
    }
    default: {
      return key satisfies never;
    }
  }
};

export const earlierPreferenceText = ({ key, earlier }: PreferenceInverse) =>
  earlier === undefined
    ? noEarlierValueText
    : Option.getOrElse(
        preferenceValueText(key, earlier.value),
        () => "an earlier value"
      );
