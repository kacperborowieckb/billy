import type { TrustLevel } from "../notes/note.ts";
import { valueSourceOf } from "./value-source.ts";
import type { DecidingValue } from "./value-source.ts";

export interface SavingRun {
  readonly ownerWords: string | undefined;
  readonly markedUntrusted: boolean;
}

export const savedText = (text: string): DecidingValue => ({
  _tag: "Text",
  forms: [text],
});

const isInOwnerWords = (saved: DecidingValue, ownerWords: string | undefined) =>
  valueSourceOf(saved, ownerWords) === "OwnerWords";

export const trustLevelOfSavedValues = (
  saved: readonly DecidingValue[],
  { ownerWords, markedUntrusted }: SavingRun
): TrustLevel =>
  !markedUntrusted || saved.every((value) => isInOwnerWords(value, ownerWords))
    ? "owner"
    : "untrusted";
