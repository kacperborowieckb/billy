import { Option } from "effect";

import type { FollowUpCall } from "../approval/follow-up-focus.ts";
import type { GateDecision } from "../approval/tool-gate.ts";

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

export const storedInputOf = <Input>(
  { followUp }: { readonly followUp?: InputFollowUp<Input> | undefined },
  decision: GateDecision,
  input: Input
) =>
  decision._tag === "RunFollowUp" && followUp !== undefined
    ? followUp.storedWith(input, decision.focus._tag === "FocusKept")
    : input;

export const followUpFocusOf = (decision: GateDecision) =>
  decision._tag === "RunFollowUp" ? { followUpFocus: decision.focus } : {};
