import type { SpokenChange } from "../receipt/spoken-change.ts";
import type { Redactor } from "../tracing/redactor.ts";

export interface RanLabel {
  readonly ran: string;
  readonly spoken?: SpokenChange | undefined;
}

export const redactedSpokenOf = (
  { redact }: Redactor["Service"],
  { verb, what, names }: SpokenChange
): SpokenChange => ({
  verb,
  what: redact(what),
  names: names.map((name) => (typeof name === "string" ? redact(name) : name)),
});

export const redactedLabelOf = (
  redactor: Redactor["Service"],
  { ran, spoken }: RanLabel
): RanLabel => ({
  ran: redactor.redact(ran),
  ...(spoken === undefined
    ? {}
    : { spoken: redactedSpokenOf(redactor, spoken) }),
});
