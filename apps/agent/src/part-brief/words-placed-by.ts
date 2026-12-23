import { isBrokenBetween } from "./known-words.ts";
import type { KnownWords } from "./known-words.ts";
import { isNumberToken, isSmallWord, makeOneDetail } from "./text-tokens.ts";
import type { TextToken } from "./text-tokens.ts";

const nextLargeWord = (tokens: readonly TextToken[], index: number) => {
  const next = tokens.findIndex(
    (token, position) => position > index && !isSmallWord(token)
  );
  return next === -1 ? undefined : next;
};

export const wordsPlacedBy = (
  known: KnownWords,
  text: string,
  tokens: readonly TextToken[]
): readonly boolean[] => {
  const touchesNext = tokens.map((first, index) => {
    const second = tokens[index + 1];
    return (
      second !== undefined &&
      known.holdsTogether({
        first: first.text,
        second: second.text,
        isBroken: isBrokenBetween(text, first, second),
      })
    );
  });
  const placed = tokens.map(({ isUrl, text: word }, index) =>
    isUrl
      ? known.holdsUrl(word)
      : touchesNext[index - 1] === true || touchesNext[index] === true
  );
  const isNewDetail = (first: TextToken, index: number) => {
    const next = nextLargeWord(tokens, index);
    const second = next === undefined ? undefined : tokens[next];
    if (next === undefined || second === undefined || isSmallWord(first)) {
      return false;
    }
    const standTogether = touchesNext.slice(index, next).every(Boolean);
    return (
      !standTogether &&
      (makeOneDetail(first, second) ||
        (isNumberToken(first) && next === index + 1))
    );
  };
  for (const [index, first] of tokens.entries()) {
    if (isNewDetail(first, index)) {
      const next = nextLargeWord(tokens, index) ?? index;
      placed[index] = false;
      placed[next] = false;
    }
  }
  return placed;
};
