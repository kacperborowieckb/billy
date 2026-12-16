import { Effect } from "effect";

import type { OfferedAction } from "../approval/offered-actions.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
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
  readonly offerDue: boolean;
}

export const identityWithoutOffer = Effect.gen(
  function* identityWithoutOfferEffect() {
    const { preset } = yield* (yield* OwnerPreferences).identityPreset;
    return { preset, offerDue: false } satisfies OwnerIdentity;
  }
);

export const identityWithOfferWhenDue = Effect.gen(
  function* identityWithOfferWhenDueEffect() {
    const { preset, source } = yield* (yield* OwnerPreferences).identityPreset;
    const offerDue =
      source === "default" &&
      !(yield* (yield* PendingApprovals).hasProposalWithAction(presetOffer));
    return { preset, offerDue } satisfies OwnerIdentity;
  }
);
