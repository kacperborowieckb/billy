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

export const wordsOf = (text: string): readonly string[] =>
  foldedText(text).match(/[\p{L}\p{N}]+/gu) ?? [];

export const withMostWords = <Named extends { readonly name: string }>(
  items: readonly Named[],
  search: string
): readonly Named[] => {
  const wanted = wordsOf(search);
  if (wanted.length === 0) {
    return items;
  }
  const counted = items.map((item) => {
    const words = wordsOf(item.name);
    const count = wanted.filter((start) =>
      words.some((word) => word.startsWith(start))
    ).length;
    return { item, count };
  });
  const most = Math.max(1, ...counted.map(({ count }) => count));
  return counted.flatMap(({ item, count }) => (count === most ? [item] : []));
};
