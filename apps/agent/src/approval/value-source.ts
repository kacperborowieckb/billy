import { boundedPartOf } from "../bounded-value.ts";
import {
  escapedForPattern,
  textFoundInWords,
  valuesFoundInWords,
} from "../routine/owner-words.ts";
import type { EntryValues, TrackerField } from "../routine/tracker-fields.ts";

export type ValueSource = "OwnerWords" | "Outside";

export interface RecordLabels {
  readonly labels: readonly string[];
  readonly otherRecordLabels: readonly string[];
}

export type DecidingValue =
  | ({ readonly _tag: "Target" | "Recipient" } & RecordLabels)
  | {
      readonly _tag: "Argument";
      readonly schema: unknown;
      readonly value: unknown;
    }
  | { readonly _tag: "Text"; readonly forms: readonly string[] }
  | {
      readonly _tag: "TrackerValues";
      readonly fields: readonly TrackerField[];
      readonly values: EntryValues;
    };

interface Span {
  readonly start: number;
  readonly end: number;
}

const addressPattern = /(?:"[^"\n]*"(?=@)|\S*)(?:@|:\/\/|www\.)\S*/gu;

const phoneNumberPattern = /\+?\d(?:[\p{Zs}\p{Pd}().]*\d){6,}/u;

const letterOrNumber = String.raw`[\p{L}\p{M}\p{N}]`;

const joiner = String.raw`[\p{Pd}\p{Cf}'’_.:/\\=&#%+]`;

const comparable = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll(/[^\S\n\r\u{2028}\u{2029}]+/gu, " ")
    .trim();

const withoutAddresses = (words: string) =>
  comparable(words).replaceAll(addressPattern, "\u{0}");

const wholeLabelSpans = (label: string, words: string): readonly Span[] => {
  const text = comparable(label.replaceAll(/\s+/gu, " "));
  if (text === "") {
    return [];
  }
  const pattern = new RegExp(
    `(?<!${letterOrNumber}${joiner}?)(?=${escapedForPattern(text)}(?!${joiner}?${letterOrNumber}))`,
    "gu"
  );
  return [...words.matchAll(pattern)].map(({ index }) => ({
    start: index,
    end: index + text.length,
  }));
};

const overlaps = (first: Span, second: Span) =>
  first.start < second.end && second.start < first.end;

const isStrictlyInside = (inner: Span, outer: Span) =>
  inner.start >= outer.start &&
  inner.end <= outer.end &&
  inner.end - inner.start < outer.end - outer.start;

const namesOneRecord = (
  { labels, otherRecordLabels }: RecordLabels,
  ownerWords: string
) => {
  const words = withoutAddresses(ownerWords);
  const spansOf = (label: string) => wholeLabelSpans(label, words);
  const otherSpans = otherRecordLabels.flatMap(spansOf);
  return labels
    .flatMap(spansOf)
    .some((own) =>
      otherSpans.every(
        (other) => !overlaps(own, other) || isStrictlyInside(other, own)
      )
    );
};

const isSingleValue = (value: unknown) =>
  typeof value !== "object" || value === null;

export const namesAnAddress = (words: string) =>
  comparable(words).search(addressPattern) !== -1 ||
  phoneNumberPattern.test(words);

const namesOnlyTheRecipient = (labels: RecordLabels, ownerWords: string) =>
  !namesAnAddress(ownerWords) && namesOneRecord(labels, ownerWords);

const argumentFound = (
  schema: unknown,
  value: unknown,
  ownerWords: string
): boolean =>
  (isSingleValue(value) && boundedPartOf(schema, value).complete) ||
  (typeof value === "string" && textFoundInWords(value, ownerWords));

const foundIn = (deciding: DecidingValue, ownerWords: string): boolean => {
  switch (deciding._tag) {
    case "Target": {
      return namesOneRecord(deciding, ownerWords);
    }
    case "Recipient": {
      return namesOnlyTheRecipient(deciding, ownerWords);
    }
    case "Argument": {
      return argumentFound(deciding.schema, deciding.value, ownerWords);
    }
    case "Text": {
      return deciding.forms.some((form) => textFoundInWords(form, ownerWords));
    }
    case "TrackerValues": {
      return valuesFoundInWords(deciding.fields, deciding.values, ownerWords);
    }
    default: {
      return deciding satisfies never;
    }
  }
};

export const valueSourceOf = (
  deciding: DecidingValue,
  ownerWords: string | undefined
): ValueSource =>
  ownerWords !== undefined && foundIn(deciding, ownerWords)
    ? "OwnerWords"
    : "Outside";
