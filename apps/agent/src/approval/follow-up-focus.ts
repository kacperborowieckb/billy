import { textFoundInWords } from "../routine/owner-words.ts";

export interface FollowUpCall {
  readonly focus: string | undefined;
  readonly openLoopCount: number;
}

export type FocusOutcome =
  | { readonly _tag: "NoFocus" }
  | { readonly _tag: "FocusKept" }
  | { readonly _tag: "FocusDropped"; readonly reason: string };

export const focusNotStoredBecause = (reason: string): FocusOutcome => ({
  _tag: "FocusDropped",
  reason,
});

export const focusOutsideOwnerWordsReason =
  "The Focus was not stored, because the words that the Owner typed in the message of this run do not hold it. The follow-up is set with its fixed text alone. Do not set it again, and do not tell the Owner that it holds the Focus.";

export const focusOutcomeOf = (
  { focus }: FollowUpCall,
  ownerWords: string | undefined
): FocusOutcome => {
  if (focus === undefined) {
    return { _tag: "NoFocus" };
  }
  return ownerWords !== undefined && textFoundInWords(focus, ownerWords)
    ? { _tag: "FocusKept" }
    : focusNotStoredBecause(focusOutsideOwnerWordsReason);
};
