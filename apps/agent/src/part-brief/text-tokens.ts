import { isNumberWord, withoutDiacritics } from "./number-words.ts";

export interface TextToken {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly isUrl: boolean;
}

const url = String.raw`https?:\/\/[^\s]*[^\s.,;:!?)\]"'”’]`;
const domain = String.raw`(?<![\p{L}\p{N}.-])(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}(?![\p{L}\p{N}])(?:[/?#][^\s]*[^\s.,;:!?)\]"'”’])?`;
const number = String.raw`\d+(?:[.,:/]\d+)*(?![\p{L}\p{M}])`;
const word = String.raw`[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*`;

const tokenPattern = new RegExp(
  String.raw`(?<url>${url}|${domain})|${number}|${word}|[^\s.,;:!?()"'’„”“–—-]`,
  "giu"
);

export const tokensOf = (text: string): readonly TextToken[] =>
  [...text.matchAll(tokenPattern)].map((match) => ({
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
    isUrl: match.groups?.["url"] !== undefined,
  }));

export const comparableUrl = (text: string) =>
  text
    .replace(/^https?:\/\//iu, "")
    .replace(/^www\./iu, "")
    .replace(/\/$/u, "");

const smallWords: ReadonlySet<string> = new Set(
  "a an the in at on of for and w we na do z ze i dla".split(" ")
);

export const isSmallWord = ({ text }: TextToken) =>
  smallWords.has(text) ||
  smallWords.has(
    text.replace(/^[A-Z](?=[a-z])/u, (first) => first.toLowerCase())
  );

const calendarWords: ReadonlySet<string> = new Set(
  [
    "january february march april may june july august september october november december",
    "jan feb mar apr jun jul aug sep sept oct nov dec",
    "stycznia lutego marca kwietnia maja czerwca lipca sierpnia wrzesnia pazdziernika listopada grudnia",
    "styczen luty marzec kwiecien maj czerwiec lipiec sierpien wrzesien pazdziernik listopad grudzien",
    "monday tuesday wednesday thursday friday saturday sunday",
    "poniedzialek wtorek sroda srode czwartek piatek sobota sobote niedziela niedziele",
  ].flatMap((words) => words.split(" "))
);

export const isNumberToken = ({ text }: TextToken) =>
  /\p{N}/u.test(text) || isNumberWord(text);

const isCalendarWord = ({ text }: TextToken) =>
  calendarWords.has(withoutDiacritics(text.toLowerCase()));

const isName = ({ text, start }: TextToken) =>
  start > 0 && /^\p{Lu}/u.test(text);

const isValue = (token: TextToken) =>
  isNumberToken(token) || isCalendarWord(token);

export const makeOneDetail = (first: TextToken, second: TextToken) =>
  (isValue(first) && isValue(second)) || (isName(first) && isName(second));
