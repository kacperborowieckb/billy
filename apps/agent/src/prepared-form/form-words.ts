import { plainWordsOf } from "../browser/plain-words.ts";

const extraWords =
  /\b(?:marketing\w*|newsletter\w*|news|offers?|promo\w*|advert\w*|insurance|ubezpieczen\w*|ofert\w*|handlow\w*|reklam\w*|werbung|angebote?n?|neuigkeiten|versicherung|upgrade|updates|events|receive|otrzymywa\w*|nowosci\w*|erhalten)\b/u;

const termsWords =
  /\b(?:terms|conditions|privacy|gdpr|agree|accept|regulamin\w*|warunk\w*|polityk\w*|prywatnosc\w*|rodo|przetwarzani\w*|zgadzam|zgod\w*|akceptuj\w*|agb|datenschutz\w*|akzeptier\w*|einverstanden|zustimm\w*)\b/u;

const depositWords =
  /\b(?:deposit|down payment|prepay\w*|prepaid|pay(?:ment)? (?:now|in advance|online)|zadat\w*|zalicz\w*|kaucj\w*|przedplat\w*|anzahlung|vorauszahlung)\b/u;

const noDeposit =
  /\b(?:no|not|without|never|bez|brak|nie|kein\w*|ohne|nicht)(?: \w+){0,4} (?:deposit|down payment|prepay\w*|pay\w*|zadat\w*|zalicz\w*|kaucj\w*|przedplat\w*|anzahlung|vorauszahlung)\b|\b(?:not|nie jest|nie sa|nicht) (?:required|needed|necessary|wymagan\w*|potrzebn\w*|erforderlich|notig|notwendig)\b/u;

const givesBack =
  /\b(?:\w*refund\w*|return\w*|zwrot\w*|zwrac\w*|zwroc\w*|\w*erstatt\w*)\b/u;

export const namesExtra = (name: string) => extraWords.test(plainWordsOf(name));

export const namesTerms = (name: string) => termsWords.test(plainWordsOf(name));

export const asksForDeposit = (text: string) =>
  text.split(/[\n.,;:!?]/u).some((clause) => {
    const words = plainWordsOf(clause);
    return (
      depositWords.test(words) &&
      (givesBack.test(words) || !noDeposit.test(words))
    );
  });
