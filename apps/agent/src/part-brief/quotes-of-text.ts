import { canBePartOfANumber } from "./number-words.ts";

const isWordCharacter = (character: string | undefined) =>
  character !== undefined && /[\p{L}\p{M}\p{N}]/u.test(character);

const cutsAWord = (text: string, index: number) =>
  isWordCharacter(text[index - 1]) && isWordCharacter(text[index]);

const longestWordAtAnEdge = 24;

const oneWord = String.raw`(?:[\p{L}\p{M}]+|\p{N}+)`;
const gapAtAnEdge = String.raw`(?:\s+and\s+|\s*and\s+|\s+and\s*|[^\p{L}\p{N}]{0,3})`;

const wordBeforePattern = new RegExp(`${oneWord}(?=${gapAtAnEdge}$)`, "u");

const wordAfterPattern = new RegExp(
  String.raw`(?<=^${gapAtAnEdge})(?!and(?!\p{L}))${oneWord}`,
  "u"
);

const wordsAround = (text: string, index: number) => {
  const windowStart = Math.max(0, index - longestWordAtAnEdge);
  const before = wordBeforePattern.exec(text.slice(windowStart, index));
  const after = wordAfterPattern.exec(
    text.slice(index, index + longestWordAtAnEdge)
  );
  return before === null || after === null
    ? undefined
    : {
        before: before[0],
        beforeStart: windowStart + before.index,
        gap: text.slice(
          windowStart + before.index + before[0].length,
          index + after.index
        ),
        after: after[0],
      };
};

const cutsANumber = (text: string, index: number) => {
  const words = wordsAround(text, index);
  return (
    words !== undefined &&
    canBePartOfANumber(words.before) &&
    canBePartOfANumber(words.after)
  );
};

const startsASentence = (text: string, index: number) =>
  index === 0 || /[.!?:]\s$/u.test(text.slice(Math.max(0, index - 2), index));

const joinsNames = ({ before, gap }: { before: string; gap: string }) =>
  gap === " " || gap === "-" || (gap === ". " && before.length <= 3);

const cutsAName = (text: string, index: number) => {
  const words = wordsAround(text, index);
  return (
    words !== undefined &&
    joinsNames(words) &&
    /^\p{Lu}/u.test(words.before) &&
    /^\p{Lu}/u.test(words.after) &&
    !startsASentence(text, words.beforeStart)
  );
};

const canStartOrEndAQuote = (text: string, index: number) =>
  !(
    cutsAWord(text, index) ||
    cutsANumber(text, index) ||
    cutsAName(text, index)
  );

const holdsWholeWords = (text: string, words: string) => {
  let index = text.indexOf(words);
  while (index !== -1) {
    if (
      canStartOrEndAQuote(text, index) &&
      canStartOrEndAQuote(text, index + words.length)
    ) {
      return true;
    }
    index = text.indexOf(words, index + 1);
  }
  return false;
};

const withLargeFirstLetter = (words: string) =>
  words.slice(0, 1).toUpperCase() + words.slice(1);

export const withPlainSpaces = (text: string) =>
  text.replaceAll(/\s+/gu, " ").trim();

export const isQuoteOf = (words: string, text: string) =>
  words !== "" &&
  (holdsWholeWords(text, words) ||
    holdsWholeWords(text, withLargeFirstLetter(words)));

const wordPattern = /[^\s.,;:!?()"'„”“]+(?:[.,;:!?'][^\s.,;:!?()"'„”“]+)*/gu;

export interface BriefPart<Source> {
  readonly text: string;
  readonly source: Source | undefined;
}

export const partsBySource = <Source>(
  brief: string,
  sourceOf: (words: string) => Source | undefined
): readonly BriefPart<Source>[] => {
  const words = [...brief.matchAll(wordPattern)].map(
    ({ 0: { length }, index }) => ({ start: index, end: index + length })
  );
  const textOf = (first: number, last: number) =>
    brief.slice(words[first]?.start, words[last]?.end);
  const goesOn = (source: Source | undefined, first: number, next: number) =>
    next < words.length &&
    sourceOf(textOf(first, next)) === source &&
    (source !== undefined || sourceOf(textOf(next, next)) === undefined);
  const parts: BriefPart<Source>[] = [];
  let first = 0;
  while (first < words.length) {
    const source = sourceOf(textOf(first, first));
    let next = first + 1;
    while (goesOn(source, first, next)) {
      next += 1;
    }
    parts.push({ text: textOf(first, next - 1), source });
    first = next;
  }
  return parts;
};
