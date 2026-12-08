import { Effect } from "effect";

import type { GateDecision, OwnerWordsRule } from "../approval/tool-gate.ts";
import { inputCheckOf } from "./input-check.ts";
import type { InputCheck } from "./input-check.ts";
import type { OwnerApproval } from "./tool-call.ts";

export interface OwnerWordsCheck<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly ruleOf: (input: Input) => OwnerWordsRule;
  readonly valuesFoundIn: (
    input: Input,
    ownerWords: string
  ) => Effect.Effect<boolean>;
}

export interface OwnerWordsChecks {
  readonly ownerWordsRuleOf?: (input: unknown) => OwnerWordsRule;
  readonly valuesInOwnerWords: (
    input: unknown,
    ownerWords: string
  ) => Effect.Effect<boolean>;
}

export const ownerWordsCheckOf = <Input>(
  check: OwnerWordsCheck<Input> | undefined
): OwnerWordsChecks => ({
  ownerWordsRuleOf: (input) =>
    check !== undefined && check.isInput(input)
      ? check.ruleOf(input)
      : "AsksOwner",
  valuesInOwnerWords: (input, ownerWords) =>
    check !== undefined && check.isInput(input)
      ? check.valuesFoundIn(input, ownerWords)
      : Effect.succeed(false),
});

export const ownerWordsOfDecision = (decision: GateDecision) =>
  (decision._tag === "RunUndoableChange" ||
    decision._tag === "RunInOwnerWords") &&
  decision.ownerWords !== undefined
    ? { ownerWords: decision.ownerWords }
    : {};

const decisionsThatKeepTheTurnTrust: ReadonlySet<GateDecision["_tag"]> =
  new Set([
    "RunUndoableChange",
    "RunNewWork",
    "RunInOwnerWords",
    "CheckOwnerWords",
  ]);

export const marksWorkUntrusted = (
  decision: GateDecision,
  turnIsUntrusted: boolean
) =>
  decision._tag === "RunMarkedUntrusted" ||
  (turnIsUntrusted && decisionsThatKeepTheTurnTrust.has(decision._tag));

export const tappedMarkOf = <Input>(
  {
    marksItsWorkUntrusted,
    undoable,
  }: {
    readonly marksItsWorkUntrusted?: InputCheck<Input> | undefined;
    readonly undoable?: InputCheck<Input> | undefined;
  },
  input: Input,
  { questionTurn }: OwnerApproval
) => ({
  markedUntrusted:
    questionTurn.trustLevel === "untrusted" &&
    (inputCheckOf(marksItsWorkUntrusted)(input) ||
      inputCheckOf(undoable)(input)),
});
