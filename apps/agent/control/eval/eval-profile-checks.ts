import { Schema } from "effect";

import {
  profileEntryKinds,
  profileEntrySources,
} from "../../src/personal-agent/storage-values.ts";
import { Count, owner, TextIncludesSchema } from "./check-fields.ts";
import type { CheckOutcome } from "./check-outcome.ts";
import type { RunObservation } from "./run-observation.ts";
import { counted, includesAll, listed, quotedParts } from "./wording.ts";

export const ProfileEntryMatchesCheckSchema = Schema.Struct({
  check: Schema.Literal("profile_entry_matches"),
  ...owner,
  textIncludes: TextIncludesSchema,
  kind: Schema.optionalKey(Schema.Literals(profileEntryKinds)),
  source: Schema.optionalKey(Schema.Literals(profileEntrySources)),
});

export const ProfileEntryCountCheckSchema = Schema.Struct({
  check: Schema.Literal("profile_entry_count"),
  ...owner,
  equals: Count,
});

export const ProfileQuestionCheckSchema = Schema.Struct({
  check: Schema.Literal("profile_question"),
  ...owner,
  factIncludes: Schema.NullOr(TextIncludesSchema),
});

type ProfileCheck =
  | typeof ProfileEntryCountCheckSchema.Type
  | typeof ProfileEntryMatchesCheckSchema.Type
  | typeof ProfileQuestionCheckSchema.Type;

const evaluateProfileQuestionCheck = (
  { factIncludes }: typeof ProfileQuestionCheckSchema.Type,
  { openProfileQuestionFact: fact }: RunObservation
): CheckOutcome => {
  const detail = listed("open question", fact === undefined ? [] : [fact]);
  if (factIncludes === null) {
    return {
      label: "profile_question: no open question about a Profile fact",
      passed: fact === undefined,
      detail,
    };
  }
  return {
    label: `profile_question: an open question about the Profile fact that includes ${quotedParts(factIncludes)}`,
    passed: fact !== undefined && includesAll(fact, factIncludes),
    detail,
  };
};

export const evaluateProfileCheck = (
  check: ProfileCheck,
  observation: RunObservation
): CheckOutcome => {
  switch (check.check) {
    case "profile_entry_matches": {
      return {
        label: `profile_entry_matches: a Profile entry${check.kind === undefined ? "" : ` of kind ${check.kind}`}${check.source === undefined ? "" : ` of source ${check.source}`} includes ${quotedParts(check.textIncludes)}`,
        passed: observation.profile.some(
          (entry) =>
            (check.kind === undefined || entry.kind === check.kind) &&
            (check.source === undefined || entry.source === check.source) &&
            includesAll(entry.text, check.textIncludes)
        ),
        detail: listed(
          "Profile entry",
          observation.profile.map(
            (entry) => `${entry.kind} (${entry.source}): ${entry.text}`
          ),
          "Profile entries"
        ),
      };
    }
    case "profile_entry_count": {
      return {
        label: `profile_entry_count: ${counted(check.equals, "Profile entry", "Profile entries")}`,
        passed: observation.profile.length === check.equals,
        detail: listed(
          "Profile entry",
          observation.profile.map((entry) => entry.text),
          "Profile entries"
        ),
      };
    }
    case "profile_question": {
      return evaluateProfileQuestionCheck(check, observation);
    }
    default: {
      return check satisfies never;
    }
  }
};
