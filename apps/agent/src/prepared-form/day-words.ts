import { plainWordsOf } from "../browser/plain-words.ts";
import type { FormFact } from "./prepared-form.ts";

const dayWord = String.raw`(?:today|tonight|tomorrow|(?:this|next|following) (?:day|week|weekend|month|morning|afternoon|evening|night)|weekend|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|dzis\w*|jutro\w*|jutrzejsz\w*|pojutrze|nastepn\w* (?:dzien|tydzien|miesiac)|poniedzial\w*|wtor\w*|srod\w*|czwart\w*|piat\w*|sobot\w*|niedziel\w*|heute|morgen|ubermorgen|nachst\w* (?:tag|woche|monat)|wochenende|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag)`;

const wordsForDays = new RegExp(String.raw`\b${dayWord}\b`, "u");

const onlyDayWord = new RegExp(`^${dayWord}$`, "u");

const month =
  "(?:jan(?:uary|uar)?|feb(?:ruary|ruar)?|mar(?:ch|zec|ca|z)?|mrz|apr(?:il)?|may|maja?|mai|june?|juni|july?|juli|aug(?:ust)?|sept?(?:ember)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cz](?:ember)?|stycz\\w*|lut(?:y|ego)|kwie\\w*|czerw\\w*|lip(?:iec|ca)|sierp\\w*|wrze\\w*|pazdz\\w*|listopad\\w*|grud\\w*)";

const calendarDate = new RegExp(
  `\\b(?:20\\d\\d \\d{1,2} \\d{1,2}|\\d{1,2} \\d{1,2} 20\\d\\d|\\d{1,2}(?:st|nd|rd|th)? ${month}|${month} \\d{1,2}(?:st|nd|rd|th)?)\\b`,
  "u"
);

const clockTime = /\b\d{1,2}(?::\d{2}|\s?[ap]m)\b/iu;

const kindsAtATime: ReadonlySet<FormFact["kind"]> = new Set([
  "date",
  "time",
  "people",
]);

const kindsWithTheDate: ReadonlySet<FormFact["kind"]> = new Set([
  "date",
  "time",
]);

export const namesDayInWords = (text: string) =>
  wordsForDays.test(plainWordsOf(text));

export const isOnlyDayWord = (text: string) =>
  onlyDayWord.test(plainWordsOf(text));

export const namesCalendarDate = (text: string) =>
  calendarDate.test(plainWordsOf(text));

export interface OfferTexts {
  readonly facts: readonly FormFact[];
  readonly choices: readonly string[];
}

const namesDayOnlyInWords = (text: string) =>
  namesDayInWords(text) && !namesCalendarDate(text);

const pageNamesDate = (facts: readonly FormFact[]) =>
  facts.some(
    ({ kind, quote }) => kindsWithTheDate.has(kind) && namesCalendarDate(quote)
  );

export const isAtATimeWithNoDate = ({ facts, choices }: OfferTexts) => {
  if (pageNamesDate(facts)) {
    return false;
  }
  const texts = [...facts.map(({ quote }) => quote), ...choices];
  return (
    texts.some(namesDayOnlyInWords) ||
    (!choices.some(namesCalendarDate) &&
      (facts.some(({ kind }) => kindsAtATime.has(kind)) ||
        texts.some((text) => clockTime.test(text))))
  );
};
