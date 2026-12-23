import { withoutDiacritics } from "./number-words.ts";
import {
  comparableUrl,
  isNumberToken,
  isSmallWord,
  makeOneDetail,
  tokensOf,
} from "./text-tokens.ts";
import type { TextToken } from "./text-tokens.ts";

interface NeighbourWords {
  readonly first: string;
  readonly second: string;
  readonly isBroken: boolean;
}

const breakPattern = /[.,;:!?()\n]/u;

export const isBrokenBetween = (
  text: string,
  first: TextToken,
  second: TextToken
) => breakPattern.test(text.slice(first.end, second.start));

const pairKeyOf = ({ first, second, isBroken }: NeighbourWords) =>
  [first, second]
    .map((word) => withoutDiacritics(word.normalize("NFC").toLowerCase()))
    .join(isBroken ? "\n" : " ");

const formsOf = (word: string) => {
  const lower = word.toLowerCase();
  return [word, lower, withoutDiacritics(word), withoutDiacritics(lower)];
};

const withSmallFirstLetter = (word: string) =>
  /^\p{Lu}[\p{Ll}\p{M}]{2,}$/u.test(word) ? word.toLowerCase() : word;

const isSameWord = (word: string, known: string) => {
  const forms = formsOf(known.normalize("NFC"));
  const wanted = word.normalize("NFC");
  return forms.includes(wanted) || forms.includes(withSmallFirstLetter(wanted));
};

const needsItsSmallWords = (first: TextToken, second: TextToken) =>
  isNumberToken(first) || isNumberToken(second) || makeOneDetail(first, second);

export class KnownWords {
  readonly #pairs = new Map<string, NeighbourWords[]>();
  readonly #urls = new Set<string>();

  constructor(texts: readonly string[]) {
    for (const text of texts) {
      this.#read(text);
    }
  }

  holdsUrl(url: string) {
    return this.#urls.has(comparableUrl(url));
  }

  holdsTogether(wanted: NeighbourWords) {
    return (this.#pairs.get(pairKeyOf(wanted)) ?? []).some(
      ({ first, second }) =>
        isSameWord(wanted.first, first) && isSameWord(wanted.second, second)
    );
  }

  #read(text: string) {
    const tokens = tokensOf(text);
    for (const [index, first] of tokens.entries()) {
      if (first.isUrl) {
        this.#urls.add(comparableUrl(first.text));
      }
      this.#readNeighbours(text, first, tokens.slice(index + 1, index + 4));
    }
  }

  #readNeighbours(
    text: string,
    first: TextToken,
    following: readonly TextToken[]
  ) {
    for (const [distance, second] of following.entries()) {
      const isBroken = isBrokenBetween(text, first, second);
      if (distance > 0 && (isBroken || needsItsSmallWords(first, second))) {
        return;
      }
      this.#add({ first: first.text, second: second.text, isBroken });
      if (!isSmallWord(second)) {
        return;
      }
    }
  }

  #add(pair: NeighbourWords) {
    const key = pairKeyOf(pair);
    const pairs = this.#pairs.get(key);
    if (pairs === undefined) {
      this.#pairs.set(key, [pair]);
    } else {
      pairs.push(pair);
    }
  }
}
