const isWordCharacter = (character: string | undefined) =>
  character !== undefined && /[\p{L}\p{M}\p{N}]/u.test(character);

const startsAWord = (text: string, index: number) =>
  !(isWordCharacter(text[index - 1]) && isWordCharacter(text[index]));

const holdsWholeWords = (text: string, words: string) => {
  let index = text.indexOf(words);
  while (index !== -1) {
    if (startsAWord(text, index) && startsAWord(text, index + words.length)) {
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
