import { escapedForPattern, lowered } from "../routine/owner-words.ts";
import type { ContactDetailName } from "./contact-detail-names.ts";

const digitGap = String.raw`(?:[^\S\n\r\uFEFF]|[()/\p{Pd}\p{Cf}]|\.(?=\d))*`;

const wholePhoneNumber = (value: string) =>
  String.raw`(?<!\d${digitGap})(?<!\+[(\p{Cf}]*)${value}(?!${digitGap}\d)`;

const addressCharacter = String.raw`[\p{L}\p{M}\p{N}]`;

const wholeEmailAddress = (value: string) =>
  String.raw`(?<!${addressCharacter}[.+_\-'’&%~#]*)(?<!_)${value}(?![.\-]*${addressCharacter})`;

const wholePatternOf = {
  phone: wholePhoneNumber,
  email: wholeEmailAddress,
} as const;

const hasKnownEnd = (
  name: ContactDetailName
): name is keyof typeof wholePatternOf => Object.hasOwn(wholePatternOf, name);

export interface DetailInWords {
  readonly name: ContactDetailName;
  readonly value: string;
}

export const isCutShortIn = ({ name, value }: DetailInWords, words: string) =>
  hasKnownEnd(name) &&
  !new RegExp(
    wholePatternOf[name](escapedForPattern(lowered(value))),
    "u"
  ).test(lowered(words));
