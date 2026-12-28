import { Effect, Schema } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import { valueArgument } from "../approval/deciding-values.ts";
import {
  identityPresetKeys,
  IdentityPresetSchema,
  identityPresetTexts,
} from "../preferences/identity-preset.ts";
import type { IdentityPreset } from "../preferences/identity-preset.ts";
import { withPreferenceUndo } from "../receipt/preference-undo.ts";
import { spokenChange } from "../receipt/spoken-change.ts";
import { sameTarget } from "../receipt/target-label.ts";
import { failingWith } from "./setting.ts";
import type { Setting, SettingServices } from "./setting.ts";

export const identityPresetNotChangedMessage =
  "The Identity Preset was not changed. Tell the Owner that you could not change it.";

export const identityPresetFields = {
  preset: IdentityPresetSchema.pipe(
    Schema.annotate({
      description:
        "With op identity_preset: the Identity Preset to use from now on.",
    })
  ),
};

export const voiceList = identityPresetKeys
  .map((preset) => `${preset}: ${identityPresetTexts[preset].voice}`)
  .join(" ");

export const presetChangeSummary = (preset: IdentityPreset) => {
  const { title, sample } = identityPresetTexts[preset];
  return `Sound ${title} from now on, for example ${quoted(sample)}`;
};

const changeIdentityPreset = Effect.fnUntraced(function* changeIdentityPreset(
  services: SettingServices,
  preset: IdentityPreset,
  toolCallId: string
) {
  const { preferences, eventId } = services;
  const result = yield* withPreferenceUndo(
    services,
    { key: "identity_preset", eventId, toolCallId },
    preferences.setIdentityPreset(preset, eventId)
  );
  return { ...result, voice: identityPresetTexts[result.preset].voice };
});

export const identityPresetSetting = (
  services: SettingServices,
  { preset }: { readonly preset: IdentityPreset }
): Setting => {
  const { title } = identityPresetTexts[preset];
  return {
    reads: false,
    undoable: true,
    decidingValues: Effect.succeed(
      valueArgument("preset", IdentityPresetSchema, preset)
    ),
    target: Effect.succeed({
      label: sameTarget(
        `change to the Identity Preset, ${title}`,
        spokenChange("change", `how I sound to ${title}`, [title])
      ),
      approvalSummary: presetChangeSummary(preset),
      work: ({ toolCallId }) =>
        changeIdentityPreset(services, preset, toolCallId).pipe(
          failingWith(() => identityPresetNotChangedMessage)
        ),
    }),
  };
};
