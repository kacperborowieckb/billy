import { isUsable, unusableMark } from "../browser/browser-look.ts";
import type { BrowserElement, BrowserLook } from "../browser/browser-look.ts";

type LookText = Pick<BrowserLook, "text" | "elements">;

const textBreak = "\u0000";

const unusablePart = new RegExp(
  `${unusableMark}[\\s\\S]*?${unusableMark}`,
  "gu"
);

const plainTextOf = (text: string) =>
  text.normalize("NFKC").replaceAll(/\s+/gu, " ").trim().toLowerCase();

const withoutUnusableParts = (text: string) =>
  text.replaceAll(unusablePart, textBreak);

const usableTextsOf = ({ name, value, states, options }: BrowserElement) =>
  isUsable(states)
    ? [
        name,
        value ?? "",
        ...(options ?? [])
          .filter((option) => isUsable(option.states))
          .map((option) => option.name),
      ].map(withoutUnusableParts)
    : [];

const unusableTextsOf = ({ name, states, options }: BrowserElement) => [
  ...(isUsable(states) ? [] : [name]),
  ...(options ?? [])
    .filter((option) => !isUsable(states) || !isUsable(option.states))
    .map((option) => option.name),
];

const allUsableTextsOf = ({ text, elements }: LookText) => [
  withoutUnusableParts(text),
  ...elements.flatMap(usableTextsOf),
];

const quoteCheckOf = ({ text, elements }: LookText) => {
  const usableTexts = allUsableTextsOf({ text, elements });
  const usableText = usableTexts.map(plainTextOf).join(textBreak);
  const usableLines = new Set(
    usableTexts.flatMap((part) =>
      part.split(new RegExp(`[\\n${textBreak}]`, "u")).map(plainTextOf)
    )
  );
  const unusableTexts = new Set(
    [
      ...(text.match(unusablePart) ?? []),
      ...elements.flatMap(unusableTextsOf),
    ].map((part) => plainTextOf(part.replaceAll(unusableMark, "")))
  );
  return (quote: string) => {
    const wanted = plainTextOf(quote);
    return (
      wanted !== "" &&
      !wanted.includes(textBreak) &&
      usableText.includes(wanted) &&
      (!unusableTexts.has(wanted) || usableLines.has(wanted))
    );
  };
};

const listMark = /(?:^|\s)\d{1,2}\)|^\s*\d{1,2}\.(?=\s)/gmu;

const numbersIn = (text: string) =>
  [...text.matchAll(/\d+/gu)].map(([digits]) =>
    digits.replace(/^0+(?=\d)/u, "")
  );

export const numbersNotIn = (
  look: LookText,
  answer: string,
  otherSources: readonly string[]
): readonly string[] => {
  const known = new Set(
    [...allUsableTextsOf(look), ...otherSources].flatMap(numbersIn)
  );
  return numbersIn(answer.replaceAll(listMark, " ")).filter(
    (digits) => !known.has(digits)
  );
};

export const quotesNotUsableIn = (
  look: LookText,
  quotes: readonly string[]
): readonly string[] => {
  const isUsableQuote = quoteCheckOf(look);
  return quotes.filter((quote) => !isUsableQuote(quote));
};
