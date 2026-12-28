import type { ProposalOffer, ProposedAction } from "../approval/proposal.ts";
import {
  identityPresetKeys,
  identityPresetTexts,
} from "../preferences/identity-preset.ts";
import type { IdentityPreset } from "../preferences/identity-preset.ts";
import { presetChangeSummary } from "../settings/identity-preset-setting.ts";
import { settingsToolName } from "../settings/settings-names.ts";
import type { SettingOp } from "../settings/settings-names.ts";

export type VoiceCard = ProposalOffer & { readonly cardText: string };

const presetOp: SettingOp = "identity_preset";

const cardOpening = "how should i sound?";

const detailHint = 'say "shorter" or "more detail" any time';

const voiceLineOf = (preset: IdentityPreset) => {
  const { title, sample } = identityPresetTexts[preset];
  return `${title}: ${sample}`;
};

const pickActionOf = (preset: IdentityPreset): ProposedAction => ({
  toolName: settingsToolName,
  frozenInput: { op: presetOp, preset },
  summary: presetChangeSummary(preset),
  callClass: "Undoable",
  quick: true,
});

export const voiceCard: VoiceCard = {
  cardText: [
    cardOpening,
    identityPresetKeys.map(voiceLineOf).join("\n"),
    detailHint,
  ].join("\n\n"),
  choices: identityPresetKeys.map((preset) => ({
    name: identityPresetTexts[preset].title,
    actions: [pickActionOf(preset)],
  })),
};
