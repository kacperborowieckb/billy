import { plainWordsOf } from "../browser/plain-words.ts";

interface Found {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

export interface CodeInMessage {
  readonly _tag: "Code";
  readonly code: string;
  readonly isAlone: boolean;
  readonly textWith: (mark: string) => string;
}

export interface UnclearNumbers {
  readonly _tag: "Unclear";
  readonly textWith: (mark: string) => string;
}

const digits =
  /(?<![\p{L}\p{N}_+]|\d[-.,:/])(?:\d(?:[ -]\d){3,7}|\d{2}(?:[ -]\d{2}){1,3}|\d{3}[ .,/-]\d{3}|\d{4}[ -]\d{4}|\d{3,8})(?![\p{L}\p{N}_]|[.,:/-]\d)/gu;

const digitsWithPrefix = /(?<![\p{L}\p{N}_])\p{Lu}-\d{4,8}(?![\p{L}\p{N}_-])/gu;

const lettersAndDigits =
  /(?<![\p{L}\p{N}_-])(?=[a-z\d-]*\d)(?=[a-z\d-]*[a-z])[a-z\d]{3,14}(?:-[a-z\d]{3,6})?(?![\p{L}\p{N}_-])/giu;

const capitals = /(?<![\p{L}\p{N}_-])[A-Z]{4,8}(?![\p{L}\p{N}_-])/gu;

const amountOrCount = /^\d{1,3}\p{Ll}+$/u;

const neverACode = [
  /https?:\/\/\S+|\S+@\S+/giu,
  /(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)|(?<!\d)\d{1,2}[-./]\d{1,2}[-./]\d{2,4}(?!\d)/gu,
  /\+\d[\d ()-]{6,}\d|(?<![\d-])\d(?:[ -]?\d){8,}(?!\d)/gu,
  /[$€£]\s?\d[\d ]*|(?<!\d)\d[\d ]*(?:[.,]\d+)?\s?(?:[$€£]|zł|zl\b|pln\b|eur\b|euro\b|usd\b|gbp\b|chf\b)/giu,
];

const namesCode =
  /\b(?:codes?|kod(?:u|em|zie)?|pin|otp|sms(?:a|em|ie)?|passcode|(?:bestatigungs|einmal|sms|verifizierungs)code)\b/u;

const namesOtherCode =
  /\b(?:(?:zip|post|postal|area|country|dial|promo|discount|voucher|gift|qr|bar) ?codes?|postcode|kod\w* (?:pocztow\w*|rabatow\w*|promocyjn\w*|kierunkow\w*)|gutscheincode|rabattcode)\b/u;

const deniesCode =
  /\b(?:no|not|never|didn t|don t|doesn t|haven t|hasn t|nie|brak|zaden|kein\w*|nicht) (?:\w+ ){0,3}(?:codes?|kod\w*|pin|otp|sms\w*|passcode|\w+code)\b/u;

const wordsBesideCode: ReadonlySet<string> = new Set(
  "a and are thanks thank you ok okay here hi hey hello i it s is the this that there my please got have go goes for from in your confirmation verification just sure yes yep was sent they me says number text message to oto jest moj ten tu masz mam prosze dzieki dziekuje hej czesc tak juz mi przyszedl dostalem dostalam wyslali z od numer a i no hier ist der das mein danke bitte es lautet ja von habe ich".split(
    " "
  )
);

const ordinaryCapitals: ReadonlySet<string> = new Set(
  "STOP WAIT OKAY HELLO THANKS CANCEL PAUSE HELP LATER NEVER SEND DONE BOOK SKIP CLOSE START AGAIN RESEND PLEASE ANULUJ CZEKAJ DZIEKI DOBRZE TERAZ POMOC WYSLIJ ZARAZ HALT WARTE DANKE BITTE NEIN SPATER ABBRUCH WHAT WHERE WHEN WHICH GREAT GOOD NICE SURE YEAH BILLY TODAY".split(
    " "
  )
);

const foundIn = (text: string, pattern: RegExp): readonly Found[] =>
  [...text.matchAll(pattern)].map((match) => ({
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));

const overlaps = (one: Found, other: Found) =>
  one.start < other.end && other.start < one.end;

const without = (text: string, found: readonly Found[], mark: string) => {
  let rest = text;
  for (const { start, end } of found.toSorted(
    (one, other) => other.start - one.start
  )) {
    rest = `${rest.slice(0, start)}${mark}${rest.slice(end)}`;
  }
  return rest;
};

const wordsAround = (text: string, found: readonly Found[]) =>
  plainWordsOf(without(text, found, " "));

const saysCode = (words: string) =>
  namesCode.test(words) && !namesOtherCode.test(words);

const isOnlyAboutCode = (words: string) =>
  words
    .split(" ")
    .every(
      (word) => word === "" || wordsBesideCode.has(word) || namesCode.test(word)
    );

const isCapitalCode = (text: string, found: Found) => {
  const words = wordsAround(text, [found]);
  return (
    (words === "" && !ordinaryCapitals.has(found.text)) ||
    (saysCode(words) &&
      saysCode(
        plainWordsOf(text.slice(0, found.start)).split(" ").at(-1) ?? ""
      ))
  );
};

const candidatesIn = (text: string): readonly Found[] => {
  const others = neverACode.flatMap((pattern) => foundIn(text, pattern));
  const candidates = [
    ...foundIn(text, digitsWithPrefix),
    ...foundIn(text, digits),
    ...foundIn(text, lettersAndDigits).filter(
      (found) => !amountOrCount.test(found.text)
    ),
    ...foundIn(text, capitals).filter((found) => isCapitalCode(text, found)),
  ]
    .filter((found) => !others.some((other) => overlaps(found, other)))
    .toSorted((one, other) => other.text.length - one.text.length);
  return candidates.filter(
    (found, index) =>
      !candidates.slice(0, index).some((earlier) => overlaps(found, earlier))
  );
};

const shortestUnclear = 4;

const signsIn = (text: string) => text.replaceAll(/[^\p{L}\p{N}]/gu, "").length;

const codeWordBefore = /^(?:code|kod|pin|otp|sms)-?(?=\d)/iu;

const codeOf = (text: string) =>
  text
    .replace(/^\p{Lu}-(?=\d+$)/u, "")
    .replace(codeWordBefore, "")
    .replaceAll(" ", "");

const plainCodeOf = (text: string) =>
  /^[\d .,/-]+$/u.test(text) ? text.replaceAll(/\D/gu, "") : codeOf(text);

export const codeInMessage = (
  text: string
): CodeInMessage | UnclearNumbers | undefined => {
  const candidates = candidatesIn(text);
  const words = wordsAround(text, candidates);
  const [first, ...others] = candidates;
  if (first === undefined) {
    return undefined;
  }
  const isAlone = isOnlyAboutCode(words);
  if (
    others.length === 0 &&
    (isAlone || (saysCode(words) && !deniesCode.test(words)))
  ) {
    return {
      _tag: "Code",
      code: plainCodeOf(first.text),
      isAlone,
      textWith: (mark) => without(text, candidates, mark),
    };
  }
  const unclear = candidates.filter(
    (found) => signsIn(found.text) >= shortestUnclear
  );
  return unclear.length === 0
    ? undefined
    : {
        _tag: "Unclear",
        textWith: (mark) => without(text, unclear, mark),
      };
};
