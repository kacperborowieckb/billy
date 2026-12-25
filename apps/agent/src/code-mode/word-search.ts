import { wordsOf } from "@repo/contracts/word-search";

const holdsWordsInOrder = (
  words: readonly string[],
  wanted: readonly string[]
) =>
  words.some((_, start) =>
    wanted.every((word, offset) => words[start + offset] === word)
  );

export const matchesWholeWords = (text: string, query: string) => {
  const wanted = wordsOf(query);
  return wanted.length > 0 && holdsWordsInOrder(wordsOf(text), wanted);
};
