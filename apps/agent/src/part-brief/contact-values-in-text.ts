import { isNumberWord } from "./number-words.ts";

const decodedPercentCodes = (text: string) =>
  text.replaceAll(/(?:%[0-9a-f]{2})+/giu, (codes) => {
    try {
      return decodeURIComponent(codes);
    } catch {
      return codes;
    }
  });

export const readableText = (text: string) =>
  decodedPercentCodes(text)
    .normalize("NFKC")
    .replaceAll(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "");

const mailName = String.raw`[\p{L}\p{N}._%+-]+`;
const mailLabel = String.raw`[\p{L}\p{N}-]+`;
const atWord = "(?:at|małpa|malpa)";
const dotWord = "(?:dot|kropka)";
const bracketed = (word: string) =>
  String.raw`\s*[(\[{<]\s*${word}\s*[)\]}>]\s*`;
const spokenDot = String.raw`(?:${bracketed(dotWord)}|\s+${dotWord}\s+)`;
const anyDot = String.raw`(?:\s*\.\s*|${spokenDot})`;
const mailProvider = String.raw`(?:gmail|googlemail|outlook|hotmail|live|yahoo|icloud|proton|protonmail|gmx|wp|o2|onet|interia|op)${anyDot}(?:com|pl|me|de|net|eu)`;

const emailPattern = new RegExp(
  [
    String.raw`[^\s@]+@[^\s@]+`,
    String.raw`${mailName}\s*@\s*${mailLabel}(?:${anyDot}${mailLabel})+`,
    String.raw`${mailName}${bracketed(atWord)}${mailLabel}(?:${anyDot}${mailLabel})+`,
    String.raw`${mailName}\s+(?:małpa|malpa)\s+${mailLabel}(?:${anyDot}${mailLabel})+`,
    String.raw`${mailName}\s+at\s+${mailLabel}(?:${spokenDot}${mailLabel})+`,
    String.raw`${mailName}\s+at\s+${mailProvider}\b`,
  ].join("|"),
  "giu"
);

const notInsideANumber = String.raw`(?<!\d[^\p{L}\p{N}]{0,3})`;
const rangeDash = String.raw`\s?[-–]\s?`;
const oneOrRange = (value: string) => `${value}(?:${rangeDash}${value})?`;
const notADigit = String.raw`(?!\d)`;

const day = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const month = "(?:0?[1-9]|1[0-2])";
const year = String.raw`(?:19|20)\d{2}`;
const fullDate = `(?:${year}-${month}-${day}|(?:${day}${rangeDash})?${day}[./-]${month}[./-]${year})`;
const clock = String.raw`(?:[01]?\d|2[0-3]):[0-5]\d`;
const roundAmount = String.raw`\d{1,2}[ .,]\d{3}[ .,]000`;
const amount = String.raw`(?:\d{1,2}[ .,]\d{3}[ .,]\d{3}|\d{1,3}[ .,]\d{3}|\d{1,8})(?:[.,]\d{2})?`;
const currency =
  "(?:\\p{Sc}|(?:zł|zl|zlotych|złotych|pln|eur|euro|euros|usd|gbp|chf|czk)(?![\\p{L}\\p{N}]))";

const plainNumberPatterns: readonly RegExp[] = [
  `${fullDate}(?:[\\s–-]{1,3}${fullDate})?`,
  oneOrRange(clock),
  oneOrRange(year),
  `${oneOrRange(amount)}\\s?${currency}`,
  `\\p{Sc}\\s?${amount}(?:${rangeDash}\\p{Sc}?\\s?${amount})?`,
  oneOrRange(roundAmount),
].map(
  (pattern) => new RegExp(`${notInsideANumber}${pattern}${notADigit}`, "giu")
);

const withPlainNumbersCovered = (text: string) => {
  let rest = text;
  for (const pattern of plainNumberPatterns) {
    rest = rest.replaceAll(pattern, (found) => "|".repeat(found.length));
  }
  return rest;
};

const phonePattern = /\+?\d(?:(?:[^\p{L}\p{N},;|]{0,3}|[,;](?!\s))\d){6,}/gu;

const numberTokenPattern = /[\p{L}\p{M}]+|\d+|[;:]/gu;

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

const withoutPhoneNumbers = (text: string) => {
  let rest = text;
  for (const { 0: found, index } of withPlainNumbersCovered(text).matchAll(
    phonePattern
  )) {
    rest = `${rest.slice(0, index)}${"\n".repeat(found.length)}${rest.slice(index + found.length)}`;
  }
  return rest;
};

export const withoutContactValues = (text: string) =>
  withoutPhoneNumbers(text.replaceAll(emailPattern, "\n"));
