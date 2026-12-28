import { Effect } from "effect";

import type { OfferedAction } from "../approval/offered-actions.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { DetailLevel } from "../preferences/detail-level.ts";
import type { IdentityPreset } from "../preferences/identity-preset.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { isSettingsCallOf } from "../settings/settings-names.ts";
import type { SettingOp } from "../settings/settings-names.ts";

const identityPresetOp: SettingOp = "identity_preset";

const presetOffer: OfferedAction = {
  storedText: identityPresetOp,
  isOffered: ({ toolName, frozenInput }) =>
    isSettingsCallOf(identityPresetOp, { toolName, input: frozenInput }),
};

export interface OwnerIdentity {
  readonly preset: IdentityPreset;
  readonly detailLevel: DetailLevel;
  readonly offerDue: boolean;
}

export const identityWithoutOffer = Effect.gen(
  function* identityWithoutOfferEffect() {
    const preferences = yield* OwnerPreferences;
    const { preset } = yield* preferences.identityPreset;
    return {
      preset,
      detailLevel: yield* preferences.detailLevel,
      offerDue: false,
    } satisfies OwnerIdentity;
  }
);

export const identityWithOfferWhenDue = Effect.gen(
  function* identityWithOfferWhenDueEffect() {
    const preferences = yield* OwnerPreferences;
    const { preset, source } = yield* preferences.identityPreset;
    const offerDue =
      source === "default" &&
      !(yield* (yield* PendingApprovals).hasProposalWithAction(presetOffer));
    return {
      preset,
      detailLevel: yield* preferences.detailLevel,
      offerDue,
    } satisfies OwnerIdentity;
  }
);
