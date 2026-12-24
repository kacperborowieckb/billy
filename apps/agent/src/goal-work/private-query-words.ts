import { textNamesGoal } from "../goal-plan/same-goal.ts";

const emailAddress = /[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+/u;

const digitGroups = /\+?\d(?:[\s().\-/]*\d){6,}/gu;

const yearOrDate = /\b(?:19|20)\d{2}(?:[-./]\d{1,2}){0,2}\b/gu;

const longNumber = /\d{5,}/gu;

const holdsPhoneNumber = (text: string) =>
  (text.match(digitGroups) ?? []).some((group) =>
    /\d/u.test(group.replaceAll(yearOrDate, ""))
  );

const namesPrivateWords = (query: string, privateWords: readonly string[]) =>
  privateWords.some((words) => textNamesGoal(query, words));

const repeatsLongNumber = (query: string, knownText: string) => {
  const known = new Set(knownText.match(longNumber));
  return (query.match(longNumber) ?? []).some((number) => known.has(number));
};

export interface KnownPrivateText {
  readonly privateWords: readonly string[];
  readonly knownText: string;
}

export const holdsPrivateText = (
  query: string,
  { privateWords, knownText }: KnownPrivateText
) =>
  emailAddress.test(query) ||
  holdsPhoneNumber(query) ||
  namesPrivateWords(query, privateWords) ||
  repeatsLongNumber(query, knownText);

export const privateWordsIn = (words: readonly string[], knownText: string) => [
  ...new Set(words.filter((word) => textNamesGoal(knownText, word))),
];

export const privateQueryRefusal =
  "Code did not send this query, because it holds an email address, a phone number, or private words of the goal. Search again with general words only.";
