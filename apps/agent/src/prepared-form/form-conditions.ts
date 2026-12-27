import type { BrowserElement, BrowserLook } from "../browser/browser-look.ts";
import { plainWordsOf } from "../browser/plain-words.ts";
import { namesCalendarDate } from "./day-words.ts";
import { namesTerms } from "./form-words.ts";
import type { FormFact } from "./prepared-form.ts";

const amount =
  /(?:[$€£]|\b(?:pln|eur|usd|gbp|chf))\s?\d|\d(?:[\d.,\s]*\d)?\s?(?:[$€£]|zł|(?:pln|eur|usd|gbp|chf|euro)\b)/iu;

const cancellation =
  /\b(?:cancel\w*|cancell?ation\w*|no show|refund\w*|anulow\w*|anuluj\w*|odwola\w*|rezygnac\w*|zwrot\w*|storn\w*|absag\w*|ruckerstatt\w*)\b/u;

const personAccepts =
  /\b(?:i (?:\w+ )?(?:agree|accept|consent|have read|confirm that)|akceptuje|zgadzam|wyrazam|zapoznal\w*|zapoznalem|ich (?:akzeptiere|stimme|habe|bin)|hiermit)\b/u;

const acceptsBySending =
  /\b(?:by (?:\w+ ){0,3}(?:click|book|send|submit|continu|reserv|plac|confirm|us)ing|klikajac|rezerwujac|wysylajac|dokonujac|przesylajac|skladajac|potwierdzajac|mit (?:dem |der |ihrer )?(?:klick|absenden|buchung|reservierung))\b/u;

const cookieWords = /\b(?:cookies?|ciastecz\w*)\b/u;

const longestLine = 300;
const mostLines = 4;

const linesOf = (text: string) => [
  ...new Set(
    text
      .split("\n")
      .map((line) => line.replaceAll(/\s+/gu, " ").trim())
      .filter((line) => line !== "")
  ),
];

const sentencesOf = (text: string) =>
  linesOf(text).flatMap((line) => line.split(/(?<=[.!?])\s+/u));

const numbersOf = (text: string): readonly string[] =>
  text.match(/\d+(?:[.,]\d+)?/gu) ?? [];

const holdsWords = (text: string, words: string) =>
  ` ${text} `.includes(` ${words} `);

const isSaidBy = (line: string, facts: readonly FormFact[]) => {
  const words = plainWordsOf(line);
  if (facts.some(({ quote }) => holdsWords(plainWordsOf(quote), words))) {
    return true;
  }
  const quoted = facts
    .map(({ quote }) => plainWordsOf(quote))
    .filter((quote) => quote !== "" && holdsWords(words, quote));
  const numbers = new Set(quoted.flatMap(numbersOf));
  return (
    quoted.length > 0 &&
    numbersOf(words).every((number) => numbers.has(number)) &&
    (!cancellation.test(words) ||
      quoted.some((quote) => cancellation.test(quote)))
  );
};

export const conditionsBeside = (
  settledText: string,
  facts: readonly FormFact[]
): readonly string[] =>
  linesOf(settledText)
    .filter(
      (line) =>
        line.length <= longestLine &&
        (amount.test(line) || cancellation.test(plainWordsOf(line))) &&
        !isSaidBy(line, facts)
    )
    .slice(0, mostLines);

export const datesBeside = (settledText: string): readonly string[] =>
  linesOf(settledText)
    .filter((line) => line.length <= longestLine && namesCalendarDate(line))
    .slice(0, mostLines);

const isByTheTap = (sentence: string) =>
  acceptsBySending.test(plainWordsOf(sentence)) &&
  sentence.length <= longestLine;

export interface TermsBesideBoxes {
  readonly byTheTap: readonly string[];
  readonly unnamed: readonly string[];
}

export const termsBesideBoxes = (
  { text }: Pick<BrowserLook, "text">,
  elements: readonly BrowserElement[],
  submit: BrowserElement
): TermsBesideBoxes => {
  const boxes = plainWordsOf(
    elements
      .filter(({ kind }) => kind === "checkbox")
      .map(({ name }) => name)
      .join("\n")
  );
  const spoken = [
    ...sentencesOf(text),
    ...elements
      .filter(
        ({ kind, number }) => kind !== "checkbox" && number !== submit.number
      )
      .map(({ name }) => name),
  ].filter((sentence) => {
    const words = plainWordsOf(sentence);
    return (
      namesTerms(sentence) &&
      !cookieWords.test(words) &&
      !boxes.includes(words) &&
      (personAccepts.test(words) || acceptsBySending.test(words))
    );
  });
  const unique = [...new Set(spoken)];
  return {
    byTheTap: unique.filter(isByTheTap),
    unnamed: unique.filter((sentence) => !isByTheTap(sentence)),
  };
};
