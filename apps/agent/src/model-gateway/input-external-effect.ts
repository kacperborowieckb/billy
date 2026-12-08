import { Effect } from "effect";

export interface InputExternalEffect<Input> {
  readonly isInput: (input: unknown) => input is Input;
  readonly of: (input: Input) => Effect.Effect<boolean>;
}

export const externalEffectOf =
  <Input>({
    hasExternalEffect,
    externalEffectOfInput,
  }: {
    readonly hasExternalEffect?: true;
    readonly externalEffectOfInput?: InputExternalEffect<Input>;
  }) =>
  (input: unknown) =>
    externalEffectOfInput?.isInput(input) === true
      ? externalEffectOfInput.of(input)
      : Effect.succeed(hasExternalEffect === true);
