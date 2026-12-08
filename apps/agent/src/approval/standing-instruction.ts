import { textFoundInWords } from "../routine/owner-words.ts";

export interface StandingInstruction {
  readonly texts: readonly string[];
}

export type StandingInstructionOfInput<Input> = (
  input: Input
) => StandingInstruction | undefined;

export interface InputStandingInstruction<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: StandingInstructionOfInput<Input>;
}

export const standingInstructionCheckOf =
  <Input>(standing: InputStandingInstruction<Input> | undefined) =>
  (input: unknown) =>
    standing !== undefined && standing.isInput(input)
      ? standing.of(input)
      : undefined;

export const storingNoStandingInstruction =
  standingInstructionCheckOf<unknown>(undefined);

export const holdsTextOutsideOwnerWords = (
  instruction: StandingInstruction | undefined,
  ownerWords: string | undefined
) =>
  instruction !== undefined &&
  !instruction.texts.every(
    (text) => ownerWords !== undefined && textFoundInWords(text, ownerWords)
  );
