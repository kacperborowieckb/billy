import { Effect } from "effect";

import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { IdentityPreset } from "../preferences/identity-preset.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { setIdentityPresetToolName } from "../preferences/set-identity-preset-tool.ts";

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
      !(yield* (yield* PendingApprovals).hasProposalWithAction(
        setIdentityPresetToolName
      ));
    return { preset, offerDue } satisfies OwnerIdentity;
  }
);
