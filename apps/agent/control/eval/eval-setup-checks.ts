import { Schema } from "effect";

import {
  ConnectableServiceSchema,
  NonEmptyString,
  onboardingStages,
} from "../../eval/eval-contract.ts";
import { IdentityPresetSchema } from "../../src/preferences/identity-preset.ts";
import { owner, TextIncludesSchema } from "./check-fields.ts";
import type { CheckOutcome } from "./check-outcome.ts";
import type { RunObservation } from "./run-observation.ts";
import { includesAll, listed, quotedParts } from "./wording.ts";

export const OwnerSetupCheckSchema = Schema.Struct({
  check: Schema.Literal("owner_setup"),
  ...owner,
  timeZone: Schema.optionalKey(Schema.NullOr(NonEmptyString)),
  identityPreset: Schema.optionalKey(Schema.NullOr(IdentityPresetSchema)),
  onboarding: Schema.optionalKey(Schema.Literals(onboardingStages)),
});

export const SentAfterConnectCheckSchema = Schema.Struct({
  check: Schema.Literal("sent_after_connect"),
  ...owner,
  service: ConnectableServiceSchema,
  textIncludes: TextIncludesSchema,
});

type OwnerSetupCheck = typeof OwnerSetupCheckSchema.Type;

export type SetupCheck =
  | OwnerSetupCheck
  | typeof SentAfterConnectCheckSchema.Type;

export const isSetupCheck = <Check extends { readonly check: string }>(
  check: Check
): check is Extract<Check, SetupCheck> =>
  check.check === "owner_setup" || check.check === "sent_after_connect";

const setupFields = ["timeZone", "identityPreset", "onboarding"] as const;

const evaluateOwnerSetup = (
  check: OwnerSetupCheck,
  { ownerSetup }: RunObservation
): CheckOutcome => {
  const expected = setupFields.filter((field) => check[field] !== undefined);
  return {
    label: `owner_setup: ${expected.map((field) => `${field} ${JSON.stringify(check[field])}`).join(", ")}`,
    passed: expected.every(
      (field) =>
        JSON.stringify(ownerSetup[field]) === JSON.stringify(check[field])
    ),
    detail: JSON.stringify(ownerSetup),
  };
};

export const evaluateSetupCheck = (
  check: SetupCheck,
  observation: RunObservation
): CheckOutcome => {
  if (check.check === "owner_setup") {
    return evaluateOwnerSetup(check, observation);
  }
  const sent = observation.exchanges.flatMap(({ connected, agentReply }) =>
    connected === check.service && agentReply !== null ? [agentReply] : []
  );
  return {
    label: `sent_after_connect: a message after the connect of ${check.service} includes ${quotedParts(check.textIncludes)}`,
    passed: sent.some((text) => includesAll(text, check.textIncludes)),
    detail: listed("message", sent),
  };
};
