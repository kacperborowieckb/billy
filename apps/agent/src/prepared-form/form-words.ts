import { plainWordsOf } from "../browser/plain-words.ts";

const extraWords =
  /\b(?:marketing\w*|newsletter\w*|news|offers?|promo\w*|advert\w*|insurance|ubezpieczen\w*|ofert\w*|handlow\w*|reklam\w*|werbung|angebote?n?|neuigkeiten|versicherung|upgrade|updates|events|receive|otrzymywa\w*|nowosci\w*|erhalten)\b/u;

const termsWords =
  /\b(?:terms|conditions|privacy|gdpr|agree|accept|regulamin\w*|warunk\w*|polityk\w*|prywatnosc\w*|rodo|przetwarzani\w*|zgadzam|zgod\w*|akceptuj\w*|agb|datenschutz\w*|akzeptier\w*|einverstanden|zustimm\w*)\b/u;

const deposits =
  "deposits?|down payments?|prepay\\w*|prepaid|pay(?:ment)? (?:now|in advance|online)|zadat\\w*|zalicz\\w*|kaucj\\w*|przedplat\\w*|anzahlung\\w*|vorauszahlung\\w*";

const negations =
  "no|not|without|never|cannot|impossible|(?:can|don|won|doesn) t|bez|brak|nie|kein\\w*|ohne|nicht";

const depositWords = new RegExp(`\\b(?:${deposits})\\b`, "u");

const negation = new RegExp(`\\b(?:${negations})\\b`, "gu");

const negatedDeposit = new RegExp(
  `\\b(?:${negations})(?: \\w+){0,5} (?:${deposits})\\b`,
  "u"
);

const notNeeded =
  /\b(?:not|nie jest|nie sa|nicht) (?:required|needed|necessary|wymagan\w*|potrzebn\w*|erforderlich|notig|notwendig)\b/u;

const givesBack =
  /\b(?:\w*refund\w*|return\w*|zwrot\w*|zwrac\w*|zwroc\w*|\w*erstatt\w*)\b/u;

export const namesExtra = (name: string) => extraWords.test(plainWordsOf(name));

export const namesTerms = (name: string) => termsWords.test(plainWordsOf(name));

const onlyWithDeposit =
  /\b(?:until|till|unless|before|dopoki|chyba ze|przed|bis|bevor|vor)\b/u;

const saysNoDeposit = (words: string) =>
  (negatedDeposit.test(words) || notNeeded.test(words)) &&
  words.match(negation)?.length === 1 &&
  !givesBack.test(words) &&
  !onlyWithDeposit.test(words);

export const asksForDeposit = (text: string) =>
  text.split(/[\n.,;:!?]/u).some((clause) => {
    const words = plainWordsOf(clause);
    return depositWords.test(words) && !saysNoDeposit(words);
  });
