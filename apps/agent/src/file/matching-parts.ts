import { indexedWordsOf, wordFormsOf } from "../notes/word-forms.ts";
import { filePartsOf } from "./file-parts.ts";

export const matchingPartsOf = (
  extract: string,
  query: string
): readonly number[] => {
  const formsOfWords = [...new Set(indexedWordsOf(query))].map(wordFormsOf);
  return filePartsOf(extract)
    .map((text, index) => {
      const words = new Set(indexedWordsOf(text));
      const matchedWords = formsOfWords.filter((forms) =>
        forms.some((form) => words.has(form))
      ).length;
      return { part: index + 1, matchedWords };
    })
    .filter(({ matchedWords }) => matchedWords > 0)
    .toSorted((first, second) => second.matchedWords - first.matchedWords)
    .map(({ part }) => part);
};
