import { escapedForPattern } from "../routine/owner-words.ts";

export interface ShownPageRequest {
  readonly maxCharacters: number;
  readonly find?: readonly string[] | undefined;
}

export interface ShownPageText {
  readonly markdown: string;
  readonly truncated: boolean;
  readonly characterCount: number;
  readonly excerpts?: string;
  readonly matchesNotShown?: number;
}

interface Span {
  readonly start: number;
  readonly end: number;
}

export const excerptSeparator = "\n[...]\n";

const cutUrlPattern = /https?:\/\/[^\s<>"'`]*$/iu;

const whitespace = /\s/u;

const firstPartOf = (markdown: string, maxCharacters: number) =>
  markdown.slice(0, maxCharacters).replace(cutUrlPattern, "");

const patternOf = (words: readonly string[]) =>
  new RegExp(
    words
      .map((word) =>
        word
          .trim()
          .split(/\s+/u)
          .map((part) => escapedForPattern(part))
          .join(String.raw`\s+`)
      )
      .join("|"),
    "giu"
  );

const matchesAfter = (
  markdown: string,
  firstPartEnd: number,
  find: readonly string[]
): readonly Span[] =>
  find.length === 0
    ? []
    : Array.from(markdown.matchAll(patternOf(find)), (match) => ({
        start: match.index,
        end: match.index + match[0].length,
      })).filter(({ end }) => end > firstPartEnd);

const isInsideWord = (text: string, index: number) =>
  index > 0 &&
  index < text.length &&
  !whitespace.test(text.charAt(index - 1)) &&
  !whitespace.test(text.charAt(index));

const wholeWordStart = (
  text: string,
  match: Span,
  { wanted, floor }: { readonly wanted: number; readonly floor: number }
) => {
  if (wanted <= floor) {
    return floor;
  }
  const gap = text.slice(wanted, match.start).search(whitespace);
  if (gap !== -1) {
    return wanted + gap;
  }
  let { start } = match;
  while (start > floor && isInsideWord(text, start)) {
    start -= 1;
  }
  return start;
};

const wholeWordEnd = (text: string, match: Span, wanted: number) => {
  let end = Math.min(wanted, text.length);
  while (end > match.end && isInsideWord(text, end)) {
    end -= 1;
  }
  while (isInsideWord(text, end)) {
    end += 1;
  }
  return end;
};

const reachOf = (matches: readonly Span[], budget: number) => {
  const matchCost = matches.reduce(
    (cost, { start, end }) => cost + end - start + excerptSeparator.length,
    0
  );
  return Math.max(0, Math.floor((budget - matchCost) / matches.length / 2));
};

const excerptsOf = (
  markdown: string,
  firstPartEnd: number,
  { matches, budget }: { matches: readonly Span[]; budget: number }
) => {
  const reach = reachOf(matches, budget);
  const excerpts: string[] = [];
  let left = budget;
  let handledEnd = firstPartEnd;
  let shownEnd = firstPartEnd;
  let matchesNotShown = 0;
  for (const match of matches) {
    if (match.end > handledEnd) {
      const start = wholeWordStart(markdown, match, {
        wanted: match.start - reach,
        floor: handledEnd,
      });
      const end = wholeWordEnd(markdown, match, match.end + reach);
      handledEnd = end;
      const cost = end - start + excerptSeparator.length;
      if (cost <= left) {
        excerpts.push(markdown.slice(start, end));
        left -= cost;
        shownEnd = end;
      }
    }
    if (match.end > shownEnd) {
      matchesNotShown += 1;
    }
  }
  return { excerpts: excerpts.join(excerptSeparator), matchesNotShown };
};

export const shownPageTextOf = (
  markdown: string,
  { maxCharacters, find }: ShownPageRequest
): ShownPageText => {
  const characterCount = markdown.length;
  if (characterCount <= maxCharacters) {
    return { markdown, truncated: false, characterCount };
  }
  if (find === undefined) {
    return {
      markdown: firstPartOf(markdown, maxCharacters),
      truncated: true,
      characterCount,
    };
  }
  const firstPart = firstPartOf(markdown, Math.floor(maxCharacters / 2));
  return {
    markdown: firstPart,
    truncated: true,
    characterCount,
    ...excerptsOf(markdown, firstPart.length, {
      matches: matchesAfter(markdown, firstPart.length, find),
      budget: maxCharacters - firstPart.length,
    }),
  };
};
