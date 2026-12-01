import { Option } from "effect";

import type { FollowUpCall, GateDecision } from "../approval/tool-gate.ts";

export interface InputFollowUp<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly holds: (input: Input) => boolean;
  readonly focusOf: (input: Input) => string | undefined;
  readonly openLoopCountOf: (input: Input) => number;
  readonly storedWith: (input: Input, keepFocus: boolean) => Input;
}

export const followUpOf =
  <Input>(followUp: InputFollowUp<Input> | undefined) =>
  (input: unknown): Option.Option<FollowUpCall> =>
    followUp !== undefined && followUp.isInput(input) && followUp.holds(input)
      ? Option.some({
          focus: followUp.focusOf(input),
          openLoopCount: followUp.openLoopCountOf(input),
        })
      : Option.none();

interface StoredInputDeclarations<Input> {
  readonly codeWrittenInput?: ((input: Input) => Input) | undefined;
  readonly followUp?: InputFollowUp<Input> | undefined;
}

export const storedInputOf = <Input>(
  { codeWrittenInput, followUp }: StoredInputDeclarations<Input>,
  decision: GateDecision,
  input: Input
) => {
  if (
    decision._tag === "RunCodeWrittenInput" &&
    codeWrittenInput !== undefined
  ) {
    return codeWrittenInput(input);
  }
  return decision._tag === "RunFollowUp" && followUp !== undefined
    ? followUp.storedWith(input, decision.focus._tag === "FocusKept")
    : input;
};

export const followUpFocusOf = (decision: GateDecision) =>
  decision._tag === "RunFollowUp" ? { followUpFocus: decision.focus } : {};
