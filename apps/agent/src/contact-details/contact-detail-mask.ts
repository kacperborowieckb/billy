import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { escapedForPattern } from "../routine/owner-words.ts";
import type { ContactDetailName } from "./contact-detail-names.ts";
import { contactDetails } from "./contact-details-schema.ts";

export const contactDetailMark = "[contact detail]";

export type TextMask = (text: string) => string;

export interface MaskedDetail {
  readonly name: ContactDetailName;
  readonly value: string;
}

const escapedCharacter = String.raw`(?:\\+[nrt"]|%[\da-fA-F]{2})`;

const wordGap = String.raw`(?:${escapedCharacter}|[^\p{L}\p{M}\p{N}]){1,8}`;

const digitGap = String.raw`(?:${escapedCharacter}|[\s().\-/]){0,3}`;

const wordStart = String.raw`(?<=^|[^\p{L}\p{M}\p{N}]|\\[nrt]|%[\da-fA-F]{2})`;

const wordEnd = String.raw`(?![\p{L}\p{M}\p{N}])`;

const digitStart = String.raw`(?<=^|[^\d]|%[\da-fA-F]{2})`;

const digitEnd = String.raw`(?!\d)`;

const digitsThatNameAPhone = 8;

const mostLeadingDigits = 7;

const wordsOf = (text: string): readonly string[] =>
  text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

const patternOfWords = (text: string) => {
  const words = wordsOf(text);
  return words.length === 0
    ? []
    : [
        new RegExp(
          `${wordStart}${words.map(escapedForPattern).join(wordGap)}${wordEnd}`,
          words.length === 1 ? "gu" : "giu"
        ),
      ];
};

const patternOfPhone = (value: string) => {
  const digits = value.match(/\d/gu) ?? [];
  const lastDigits = digits.slice(-digitsThatNameAPhone).join(digitGap);
  return digits.length === 0
    ? []
    : [
        new RegExp(
          String.raw`${digitStart}\+?(?:\d${digitGap}){0,${mostLeadingDigits}}${lastDigits}${digitEnd}`,
          "gu"
        ),
      ];
};

const linesOfAddress = (value: string) =>
  value
    .split(/[,;\n]/u)
    .filter((line) => /\p{L}/u.test(line) && /\p{N}/u.test(line));

const patternsOf = ({ name, value }: MaskedDetail) => {
  switch (name) {
    case "phone": {
      return patternOfPhone(value);
    }
    case "address": {
      return [value, ...linesOfAddress(value)].flatMap(patternOfWords);
    }
    case "name":
    case "email": {
      return patternOfWords(value);
    }
    default: {
      return name satisfies never;
    }
  }
};

export const contactDetailMaskOf = (
  details: readonly MaskedDetail[]
): TextMask | undefined => {
  const patterns = details.flatMap(patternsOf);
  return patterns.length === 0
    ? undefined
    : (text) => {
        let masked = text;
        for (const pattern of patterns) {
          masked = masked.replaceAll(pattern, contactDetailMark);
        }
        return masked;
      };
};

export const storedContactDetailMask = (
  database: AgentStorage["Service"]["database"]
) =>
  database
    .select({ name: contactDetails.name, value: contactDetails.value })
    .from(contactDetails)
    .pipe(Effect.map(contactDetailMaskOf));
