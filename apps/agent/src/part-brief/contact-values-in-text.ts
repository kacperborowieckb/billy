import { isNumberWord } from "./number-words.ts";

const decodedPercentCodes = (text: string) =>
  text.replaceAll(/(?:%[0-9a-f]{2})+/giu, (codes) => {
    try {
      return decodeURIComponent(codes);
    } catch {
      return codes;
    }
  });

const decodedHtmlCodes = (text: string) =>
  text
    .replaceAll(/&commat;|&#0*64;|&#x0*40;/giu, "@")
    .replaceAll(/&period;|&#0*46;|&#x0*2e;/giu, ".");

export const readableText = (text: string) =>
  decodedHtmlCodes(decodedPercentCodes(text))
    .normalize("NFKC")
    .replaceAll(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "");

const mailName = String.raw`[\p{L}\p{N}._%+-]{1,64}`;
const mailLabel = String.raw`[\p{L}\p{N}-]{1,63}`;
const mailEnding = String.raw`\p{L}{2,}`;
const bracketedAt = "(?:a|at|ät|małpa|malpa|arobase|arroba)";
const dotWord = "(?:dot|kropka|punkt|point|punto)";
const bracketed = (word: string) =>
  String.raw`\s*[(\[{<]\s*${word}\s*[)\]}>]\s*`;
const spoken = (word: string) =>
  String.raw`(?:${bracketed(word)}|[\s_]+${word}[\s_]+)`;
const spokenDot = spoken(dotWord);
const anyDot = String.raw`(?:\s*\.\s*|${spokenDot})`;
const nameWithADot = String.raw`[\p{L}\p{N}]{1,64}[._][\p{L}\p{N}._]{0,64}`;
const mailOnlyProvider =
  "(?:gmail|googlemail|outlook|hotmail|icloud|proton|protonmail|gmx)";

const emailPattern = new RegExp(
  [
    String.raw`${mailName}\s*@\s*(?:${mailLabel}${anyDot})+${mailEnding}`,
    String.raw`[^\s@]{1,64}@(?:[^\s@.]{1,63}\.)+${mailEnding}`,
    String.raw`${mailName}${bracketed(bracketedAt)}(?:${mailLabel}${anyDot})+${mailEnding}`,
    String.raw`${mailName}[\s_]+(?:ät|małpa|malpa|arobase|arroba)[\s_]+(?:${mailLabel}${anyDot})+${mailEnding}`,
    String.raw`${mailName}[\s_]+at[\s_]+(?:${mailLabel}${spokenDot})+${mailEnding}`,
    String.raw`${nameWithADot}\s+at\s+(?:${mailLabel}\.)+${mailEnding}`,
    String.raw`${mailName}\s+at\s+${mailOnlyProvider}\.${mailEnding}`,
  ].join("|"),
  "giu"
);

const notAfterANumber = String.raw`(?<!\d[^\p{L}\p{N}]{0,3})`;
const notAfterADigit = String.raw`(?<!\d)`;
const notBeforeADigit = String.raw`(?!\d)`;
const rangeDash = String.raw`\s?[-–]\s?`;
const oneOrRange = (value: string) => `${value}(?:${rangeDash}${value})?`;

const day = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const month = "(?:0?[1-9]|1[0-2])";
const year = String.raw`(?:19|20)\d{2}`;
const dayWithoutYear = `${day}(?:[./]${month})?[.]?`;
const fullDate = `(?:${year}-${month}-${day}|(?:${dayWithoutYear}${rangeDash})?${day}[./-]${month}[./-]${year})`;
const shortDate = `${day}[.]${month}[.]\\d{2}`;
const roundNumber = String.raw`\d{1,3}[ .,]?000`;
const clock = String.raw`(?:[01]?\d|2[0-3]):[0-5]\d`;
const roundAmount = String.raw`\d[ .,]\d{3}[ .,]000`;
const amount = String.raw`(?:\d{1,2}[ .,]\d{3}[ .,]\d{3}|\d{1,3}[ .,]\d{3}|\d{1,8})(?:[.,]\d{2})?`;
const currency = String.raw`(?:\p{Sc}|(?:zł|zl|zlotych|złotych|pln|eur|euro|euros|usd|gbp|chf|czk)(?![\p{L}\p{N}]))`;

const plainNumberPatterns: readonly RegExp[] = [
  String.raw`(?<=\p{L})\d{1,2}`,
  String.raw`(?<=https?:\/\/\S{0,300})(?<!\d)\d{7,8}`,
  `${notAfterADigit}${fullDate}`,
  `${notAfterADigit}${oneOrRange(shortDate)}(?![./-]?\\d)`,
  `${notAfterANumber}${roundNumber}${rangeDash}${roundNumber}`,
  `${notAfterADigit}${oneOrRange(clock)}`,
  `${notAfterADigit}${year}${rangeDash}${year}`,
  `${notAfterANumber}${year}(?:[\\s,]{1,2}${year})*`,
  `${notAfterANumber}${oneOrRange(amount)}\\s?${currency}`,
  `${notAfterANumber}\\p{Sc}\\s?${amount}(?:${rangeDash}\\p{Sc}?\\s?${amount})?`,
  `${notAfterANumber}${oneOrRange(roundAmount)}`,
].map((pattern) => new RegExp(`${pattern}${notBeforeADigit}`, "giu"));

const withPlainNumbersCovered = (text: string) => {
  let rest = text;
  for (const pattern of plainNumberPatterns) {
    rest = rest.replaceAll(pattern, (found) => "|".repeat(found.length));
  }
  return rest;
};

const phonePattern = /\+?\p{Nd}(?:[^\p{L}\p{N}|]{0,3}\p{Nd}){6,}/gu;

const numberTokenPattern = /[\p{L}\p{M}]+|\d+/gu;

const fewestWordsOfAPhoneNumber = 5;

const holdsPhoneInWords = (text: string) => {
  let numbers = 0;
  let words = 0;
  for (const [token] of text.matchAll(numberTokenPattern)) {
    const isWord = isNumberWord(token);
    const isNumber = isWord || /^\d+$/u.test(token);
    numbers = isNumber ? numbers + 1 : 0;
    words = isNumber ? words + Number(isWord) : 0;
    if (numbers >= fewestWordsOfAPhoneNumber && words > 0) {
      return true;
    }
  }
  return false;
};

export const holdsEmailAddress = (text: string) =>
  readableText(text).search(emailPattern) !== -1;

export const holdsPhoneNumber = (text: string) => {
  const readable = readableText(text);
  return (
    withPlainNumbersCovered(readable).search(phonePattern) !== -1 ||
    holdsPhoneInWords(readable)
  );
};

const contactValueSpansIn = (text: string) =>
  [
    ...text.matchAll(emailPattern),
    ...withPlainNumbersCovered(text).matchAll(phonePattern),
  ]
    .map(({ 0: { length }, index }) => ({ start: index, end: index + length }))
    .toSorted((first, second) => first.start - second.start);

export const textsBetweenContactValues = (text: string): readonly string[] => {
  const texts: string[] = [];
  let rest = 0;
  for (const { start, end } of contactValueSpansIn(text)) {
    texts.push(text.slice(rest, Math.max(rest, start)));
    rest = Math.max(rest, end);
  }
  return [...texts, text.slice(rest)];
};
