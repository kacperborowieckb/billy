import type { ToolCall } from "../model-gateway/tool-call.ts";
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

export const savedTexts = (texts: readonly (string | undefined)[]) =>
  texts.flatMap((text) => (text === undefined ? [] : [savedText(text)]));

export const savingRunOfCall = (
  {
    markedUntrusted,
    ownerWords,
    ownerApproval,
  }: Pick<ToolCall, "markedUntrusted" | "ownerWords" | "ownerApproval">,
  questionTurnWords: string | undefined
): SavingRun =>
  ownerApproval === undefined
    ? { ownerWords, markedUntrusted }
    : {
        ownerWords: questionTurnWords,
        markedUntrusted: ownerApproval.questionTurn.trustLevel === "untrusted",
      };

const isInOwnerWords = (saved: DecidingValue, ownerWords: string | undefined) =>
  valueSourceOf(saved, ownerWords) === "OwnerWords";

export const trustLevelOfSavedValues = (
  saved: readonly DecidingValue[],
  { ownerWords, markedUntrusted }: SavingRun
): TrustLevel =>
  !markedUntrusted || saved.every((value) => isInOwnerWords(value, ownerWords))
    ? "owner"
    : "untrusted";
