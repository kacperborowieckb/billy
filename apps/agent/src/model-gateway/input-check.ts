export interface InputCheck<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly holds: (input: Input) => boolean;
}

export const inputCheckOf =
  <Input>(check: InputCheck<Input> | undefined) =>
  (input: unknown) =>
    check !== undefined && check.isInput(input) && check.holds(input);
