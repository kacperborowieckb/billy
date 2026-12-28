import { Effect } from "effect";

import type { DetailLevel } from "../preferences/detail-level.ts";
import type { IdentityPreset } from "../preferences/identity-preset.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";

export interface OwnerIdentity {
  readonly preset: IdentityPreset;
  readonly detailLevel: DetailLevel;
}

export const ownerIdentity = Effect.gen(function* ownerIdentityEffect() {
  const preferences = yield* OwnerPreferences;
  const { preset } = yield* preferences.identityPreset;
  return {
    preset,
    detailLevel: yield* preferences.detailLevel,
  } satisfies OwnerIdentity;
});
