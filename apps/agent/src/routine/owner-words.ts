import { Option, Result } from "effect";

import type {
  Amount,
  EntryValues,
  StoredValue,
  TrackerField,
} from "./tracker-fields.ts";
import { doneFieldKey, fieldUnitOf, fieldValueOf } from "./tracker-fields.ts";
import { convertedAmount, isSameUnit } from "./units.ts";

interface NumberInWords {
  readonly amount: number;
  readonly unitWord: string | undefined;
}

interface ClockTime {
  readonly hour: number;
  readonly minute: number;
}

const doneWords: ReadonlySet<string> = new Set([
  "did",
  "done",
  "went",
  "finished",
  "completed",
  "complete",
  "yes",
]);

const skipWords: ReadonlySet<string> = new Set([
  "skip",
  "skipped",
  "skipping",
  "missed",
  "didn't",
  "didnt",
  "didn’t",
  "not",
  "no",
]);

const unitOfWord: Readonly<Record<string, string>> = {
  k: "km",
  km: "km",
  kms: "km",
  kilometer: "km",
  kilometers: "km",
  kilometre: "km",
  kilometres: "km",
  mi: "mi",
  mile: "mi",
  miles: "mi",
  m: "m",
  meter: "m",
  meters: "m",
  metre: "m",
  metres: "m",
  kg: "kg",
  kgs: "kg",
  kilo: "kg",
  kilos: "kg",
  lb: "lb",
  lbs: "lb",
  pound: "lb",
  pounds: "lb",
  g: "g",
  gram: "g",
  grams: "g",
  s: "s",
  sec: "s",
  secs: "s",
  second: "s",
  seconds: "s",
  min: "min",
  mins: "min",
  minute: "min",
  minutes: "min",
  h: "h",
  hr: "h",
  hrs: "h",
  hour: "h",
  hours: "h",
  l: "l",
  liter: "l",
  liters: "l",
  litre: "l",
  litres: "l",
  ml: "ml",
};

const wordPattern = /[\p{L}\p{N}'’]+/gu;

const numberPattern =
  /(?<![\p{L}\p{N}])(?<amount>[-−]?\d+(?:[.,]\d+)?)\s*(?<unit>[a-z]+)?/gu;

const clockPattern =
  /\b(?<hour>\d{1,2})(?::(?<minute>\d{2}))?\s*(?<half>am|pm)?\b/gu;

export const lowered = (words: string) => words.normalize("NFKC").toLowerCase();

const wordsOf = (words: string) => new Set(lowered(words).match(wordPattern));

export const numbersInWords = (words: string): readonly NumberInWords[] =>
  [...lowered(words).matchAll(numberPattern)].map(({ groups }) => ({
    amount: Number(
      (groups?.["amount"] ?? "").replace("−", "-").replace(",", ".")
    ),
    unitWord: groups?.["unit"],
  }));

const hourOf = (hour: number, half: string | undefined) => {
  if (half === "am") {
    return hour % 12;
  }
  return half === "pm" ? (hour % 12) + 12 : hour;
};

const clockTimesOf = (words: string): readonly ClockTime[] =>
  [...lowered(words).matchAll(clockPattern)].flatMap(({ groups }) => {
    const hour = groups?.["hour"];
    const minute = groups?.["minute"];
    const half = groups?.["half"];
    if (minute === undefined && half === undefined) {
      return [];
    }
    return [
      { hour: hourOf(Number(hour), half), minute: Number(minute ?? "0") },
    ];
  });

const conversionTolerance = 0.005;

const exactTolerance = 1e-9;

const isExact = (found: number, logged: number) =>
  Math.abs(found - logged) <= exactTolerance;

const isConvertedClose = (found: number, logged: number) =>
  Math.abs(found - logged) <= Math.abs(logged) * conversionTolerance;

const isInUnit = (unitWord: string, unit: string) => {
  const unitKey = lowered(unit).trim();
  return unitWord === unitKey || unitOfWord[unitWord] === unitKey;
};

const isUnitWord = (word: string, value: Amount, fieldUnit: string) =>
  unitOfWord[word] !== undefined ||
  isInUnit(word, value.unit) ||
  isInUnit(word, fieldUnit);

const unitWordOf = (
  word: string | undefined,
  value: Amount,
  fieldUnit: string
) =>
  word !== undefined && isUnitWord(word, value, fieldUnit) ? word : undefined;

const amountMatches = (
  found: NumberInWords,
  value: Amount,
  fieldUnit: string
): boolean => {
  const { amount } = found;
  const unitWord = unitWordOf(found.unitWord, value, fieldUnit);
  if (unitWord === undefined) {
    return isSameUnit(value.unit, fieldUnit) && isExact(amount, value.amount);
  }
  if (isInUnit(unitWord, value.unit)) {
    return isExact(amount, value.amount);
  }
  const knownUnit = unitOfWord[unitWord];
  return (
    knownUnit !== undefined &&
    Option.exists(convertedAmount(amount, knownUnit, value.unit), (converted) =>
      isConvertedClose(converted, value.amount)
    )
  );
};

const amountFound = (value: Amount, field: TrackerField, words: string) =>
  numbersInWords(words).some((found) =>
    amountMatches(found, value, fieldUnitOf(field) ?? "")
  );

export const numberFoundInWords = (value: number, words: string) =>
  numbersInWords(words).some(({ amount }) => isExact(amount, value));

export const clockTimeFoundInWords = (value: string, words: string) => {
  const [hour, minute] = value.split(":").map(Number);
  return clockTimesOf(words).some(
    (found) => found.hour === hour && found.minute === minute
  );
};

export const escapedForPattern = (text: string) =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

export const textFoundInWords = (value: string, words: string) => {
  const text = lowered(value).trim();
  return (
    text !== "" &&
    new RegExp(
      String.raw`(?<![\p{L}\p{N}])${escapedForPattern(text)}(?![\p{L}\p{N}])`,
      "u"
    ).test(lowered(words))
  );
};

const anyWordIn = (set: ReadonlySet<string>, words: string) =>
  [...wordsOf(words)].some((word) => set.has(word));

const plainValueFound = (
  field: TrackerField,
  value: StoredValue,
  words: string
): boolean => {
  if (typeof value === "object") {
    return amountFound(value, field, words);
  }
  if (typeof value === "number") {
    return numberFoundInWords(value, words);
  }
  if (typeof value === "boolean") {
    return anyWordIn(value ? doneWords : skipWords, words);
  }
  return field.type === "time"
    ? clockTimeFoundInWords(value, words)
    : textFoundInWords(value, words);
};

const fieldOf = (fields: readonly TrackerField[], key: string) =>
  fields.find((field) => field.key === key);

const otherValueFound = (
  fields: readonly TrackerField[],
  values: EntryValues,
  words: string
) =>
  Object.entries(values).some(([key, value]) => {
    const field = fieldOf(fields, key);
    return (
      key !== doneFieldKey &&
      field !== undefined &&
      plainValueFound(field, value, words)
    );
  });

const doneFound = (
  fields: readonly TrackerField[],
  values: EntryValues,
  words: string
) =>
  !anyWordIn(skipWords, words) &&
  (anyWordIn(doneWords, words) || otherValueFound(fields, values, words));

interface LoggedEntry {
  readonly fields: readonly TrackerField[];
  readonly values: EntryValues;
}

const valueFound = (
  { fields, values }: LoggedEntry,
  key: string,
  words: string
) => {
  const field = fieldOf(fields, key);
  const value = values[key];
  if (field === undefined || value === undefined) {
    return false;
  }
  return field.type === "done" && value === true
    ? doneFound(fields, values, words)
    : plainValueFound(field, value, words);
};

export const valuesFoundInWords = (
  fields: readonly TrackerField[],
  values: EntryValues,
  words: string
) =>
  Object.keys(values).every((key) =>
    valueFound({ fields, values }, key, words)
  );

const checkedValueOf = (
  fields: readonly TrackerField[],
  key: string,
  raw: unknown
): Option.Option<StoredValue> => {
  const field = fieldOf(fields, key);
  return field === undefined
    ? Option.none()
    : Result.getSuccess(fieldValueOf(field, raw));
};

export const checkedValuesOf = (
  fields: readonly TrackerField[],
  raw: Readonly<Record<string, unknown>>
): Option.Option<EntryValues> => {
  const checked = Object.entries(raw).map(
    ([key, value]) => [key, checkedValueOf(fields, key, value)] as const
  );
  if (checked.some(([, value]) => Option.isNone(value))) {
    return Option.none();
  }
  return Option.some(
    Object.fromEntries(
      checked.flatMap(([key, value]) =>
        Option.isSome(value) ? [[key, value.value]] : []
      )
    )
  );
};

export const rawValuesFoundInWords = (
  fields: readonly TrackerField[],
  raw: Readonly<Record<string, unknown>>,
  words: string
) =>
  Option.match(checkedValuesOf(fields, raw), {
    onNone: () => false,
    onSome: (values) => valuesFoundInWords(fields, values, words),
  });
