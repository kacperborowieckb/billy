import { Schema } from "effect";

import { selfStartedKinds } from "./goal-lesson-values.ts";
import type { SelfStartedKind } from "./goal-lesson-values.ts";

export const HelpRuleSchema = Schema.Struct({
  kind: Schema.Literals(selfStartedKinds),
  rule: Schema.Literals(["stopped", "start_again"]),
  at: Schema.String,
});

export type HelpRule = typeof HelpRuleSchema.Type;

export interface HelpRuleChange {
  readonly stopHelp?: readonly SelfStartedKind[] | undefined;
  readonly startHelpAgain?: readonly SelfStartedKind[] | undefined;
}

export const helpRuleOf = (
  rules: readonly HelpRule[] | undefined,
  kind: SelfStartedKind
) => rules?.find((rule) => rule.kind === kind);

export const isStoppedByOwner = (
  rules: readonly HelpRule[] | undefined,
  kind: SelfStartedKind
) => helpRuleOf(rules, kind)?.rule === "stopped";

const changedRuleOf = (
  kind: SelfStartedKind,
  { stopHelp = [], startHelpAgain = [] }: HelpRuleChange
) => {
  if (stopHelp.includes(kind)) {
    return "stopped";
  }
  return startHelpAgain.includes(kind) ? "start_again" : undefined;
};

export const helpRulesAfter = (
  before: readonly HelpRule[] | undefined,
  change: HelpRuleChange,
  at: string
): readonly HelpRule[] =>
  selfStartedKinds.flatMap((kind) => {
    const changed = changedRuleOf(kind, change);
    const kept = helpRuleOf(before, kind);
    if (changed === undefined) {
      return kept === undefined ? [] : [kept];
    }
    return [{ kind, rule: changed, at }];
  });

export const kindsStoppedBy = (
  before: readonly HelpRule[] | undefined,
  after: readonly HelpRule[] | undefined
) =>
  selfStartedKinds.filter(
    (kind) => isStoppedByOwner(after, kind) && !isStoppedByOwner(before, kind)
  );
