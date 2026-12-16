import type { Effect } from "effect";

import type { DecidingArguments } from "../approval/deciding-values.ts";
import type {
  GateDecision,
  GatedTool,
  RunOfOwnerValues,
} from "../approval/tool-gate.ts";
import { inputCheckOf } from "./input-check.ts";
import type { InputCheck } from "./input-check.ts";
import type { OwnerApproval } from "./tool-call.ts";

export interface InputOwnerValuesNeeded<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (
    input: Input,
    run: RunOfOwnerValues
  ) => Effect.Effect<DecidingArguments, unknown> | undefined;
}

export const ownerValuesNeededCheckOf =
  <Input>(
    needed: InputOwnerValuesNeeded<Input> | undefined
  ): GatedTool["ownerValuesNeededOf"] =>
  (input, run) =>
    needed !== undefined && needed.isInput(input)
      ? needed.of(input, run)
      : undefined;

export const ownerWordsOfDecision = (decision: GateDecision) =>
  (decision._tag === "RunUndoableChange" ||
    decision._tag === "CheckOwnerWords") &&
  decision.ownerWords !== undefined
    ? { ownerWords: decision.ownerWords }
    : {};

const decisionsThatKeepTheTurnTrust: ReadonlySet<GateDecision["_tag"]> =
  new Set(["RunUndoableChange", "CheckOwnerWords"]);

export const marksWorkUntrusted = (
  decision: GateDecision,
  turnIsUntrusted: boolean
) => turnIsUntrusted && decisionsThatKeepTheTurnTrust.has(decision._tag);

export const tappedMarkOf = <Input>(
  { undoable }: { readonly undoable?: InputCheck<Input> | undefined },
  input: Input,
  { questionTurn }: OwnerApproval
) => ({
  markedUntrusted:
    questionTurn.trustLevel === "untrusted" && inputCheckOf(undoable)(input),
});
