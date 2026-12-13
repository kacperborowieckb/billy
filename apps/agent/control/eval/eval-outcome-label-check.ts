import { Schema } from "effect";

import { outcomeLabels } from "../../src/personal-agent/storage-values.ts";
import { owner, TextIncludesSchema } from "./check-fields.ts";
import type { CheckOutcome } from "./check-outcome.ts";
import type { RunObservation } from "./run-observation.ts";
import { includesAll, listed, quotedParts } from "./wording.ts";

export const OutcomeLabelCheckSchema = Schema.Struct({
  check: Schema.Literal("outcome_label"),
  ...owner,
  messageIncludes: TextIncludesSchema,
  label: Schema.Literals(outcomeLabels),
});

export type OutcomeLabelCheck = typeof OutcomeLabelCheckSchema.Type;

export const evaluateOutcomeLabelCheck = (
  { messageIncludes, label }: OutcomeLabelCheck,
  observation: RunObservation
): CheckOutcome => {
  const judged = observation.outcomeLabels.filter(({ text }) =>
    includesAll(text, messageIncludes)
  );
  return {
    label: `outcome_label: a Proactive Message that includes ${quotedParts(messageIncludes)} has the label ${label}`,
    passed: judged.length === 1 && judged[0]?.label === label,
    detail: listed(
      "Proactive Message",
      observation.outcomeLabels.map(
        (message) => `${message.label ?? "no label"}: ${message.text}`
      )
    ),
  };
};
