const lettersWithNoDecomposition: Readonly<Record<string, string>> = {
  ł: "l",
  ø: "o",
  đ: "d",
  ß: "ss",
};

const foldedText = (text: string) =>
  text
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(
      /[łøđß]/gu,
      (letter) => lettersWithNoDecomposition[letter] ?? letter
    );

const wordsOf = (text: string) =>
  foldedText(text).match(/[\p{L}\p{N}]+/gu) ?? [];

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
