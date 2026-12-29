import { Option, Result, Schema, SchemaTransformation } from "effect";

import { LocalClockTimeSchema } from "../time/recurrence-rule.ts";
import {
  canConvert,
  convertedAmount,
  durationUnit,
  isTimeUnit,
  knownUnits,
  roundedAmount,
} from "./units.ts";

export const fieldTypes = [
  "done",
  "number",
  "count",
  "duration",
  "choice",
  "scale",
  "text",
  "time",
] as const;

export type FieldType = (typeof fieldTypes)[number];

export const addedFieldTypes = fieldTypes.filter((type) => type !== "done");

export const textFieldTypes: ReadonlySet<FieldType> = new Set([
  "text",
  "choice",
]);

export const doneFieldKey = "done";

export const maxFieldLabelCharacters = 30;

export const FieldKeySchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,29}$/u))
);

export const maxTextValueCharacters = 200;

export const maxChoiceOptions = 12;

const scaleMinimum = 1;

const scaleMaximum = 5;

export const TrackerFieldSchema = Schema.Struct({
  key: Schema.String,
  type: Schema.Literals(fieldTypes),
  label: Schema.optionalKey(Schema.String),
  unit: Schema.optionalKey(Schema.String),
  options: Schema.optionalKey(Schema.Array(Schema.String)),
  optional: Schema.optionalKey(Schema.Boolean),
});

export type TrackerField = typeof TrackerFieldSchema.Type;

export const TrackerFieldsJsonSchema = Schema.fromJsonString(
  Schema.Array(TrackerFieldSchema)
);

export const encodeFields = Schema.encodeSync(TrackerFieldsJsonSchema);

export const decodeFields = Schema.decodeUnknownSync(TrackerFieldsJsonSchema);

export const yesOrNoHabitFields: readonly TrackerField[] = [
  { key: doneFieldKey, type: "done" },
];

const AmountSchema = Schema.Struct({
  amount: Schema.Finite,
  unit: Schema.String,
});

export type Amount = typeof AmountSchema.Type;

const StoredValueSchema = Schema.Union([
  Schema.Boolean,
  Schema.Finite,
  Schema.String,
  AmountSchema,
]);

export type StoredValue = typeof StoredValueSchema.Type;

export type EntryValues = Readonly<Record<string, StoredValue>>;

export const EntryValuesJsonSchema = Schema.fromJsonString(
  Schema.Record(Schema.String, StoredValueSchema)
);

export const encodeEntryValues = Schema.encodeSync(EntryValuesJsonSchema);

export const decodeEntryValues = Schema.decodeUnknownSync(
  EntryValuesJsonSchema
);

const unitPattern = /[a-zA-Z]+$/u;

const AmountFromTextSchema = Schema.Trim.pipe(
  Schema.check(Schema.isPattern(/^-?\d+(?:\.\d+)?\s*[a-zA-Z]+$/u)),
  Schema.decodeTo(
    AmountSchema,
    SchemaTransformation.transform({
      decode: (text) => {
        const unit = unitPattern.exec(text)?.[0] ?? "";
        return {
          amount: Number(text.slice(0, -unit.length).trim()),
          unit,
        };
      },
      encode: ({ amount, unit }) => `${amount} ${unit}`,
    })
  )
);

const decodeAmountText = Schema.decodeUnknownOption(AmountFromTextSchema);

const isAmount = Schema.is(AmountSchema);
const isFinite = Schema.is(Schema.Finite);
const isBoolean = Schema.is(Schema.Boolean);
const isString = Schema.is(Schema.String);
const isCount = Schema.is(
  Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)))
);
const isScale = Schema.is(
  Schema.Int.pipe(
    Schema.check(
      Schema.isBetween({ minimum: scaleMinimum, maximum: scaleMaximum })
    )
  )
);
const isClockTime = Schema.is(LocalClockTimeSchema);
const isShortText = Schema.is(
  Schema.String.pipe(Schema.check(Schema.isMaxLength(maxTextValueCharacters)))
);

export const fieldUnitOf = (field: TrackerField) =>
  field.unit ?? (field.type === "duration" ? durationUnit : undefined);

export const fieldLabelOf = (field: TrackerField) => field.label ?? field.key;

const rawAmountOf = (raw: unknown, unit: string): Option.Option<Amount> => {
  if (isFinite(raw)) {
    return Option.some({ amount: raw, unit });
  }
  if (isAmount(raw)) {
    return Option.some(raw);
  }
  return decodeAmountText(raw);
};

const amountValueOf = (
  field: TrackerField,
  raw: unknown
): Result.Result<StoredValue, string> => {
  const unit = fieldUnitOf(field) ?? "";
  const amount = rawAmountOf(raw, unit);
  if (Option.isNone(amount)) {
    return Result.fail(
      `${field.key} needs a number with a unit, like 5 ${unit}`
    );
  }
  if (unit !== "" && !canConvert(amount.value.unit, unit)) {
    return Result.fail(
      `${field.key} is in ${unit}; ${amount.value.unit} does not convert to it`
    );
  }
  return Result.succeed(amount.value);
};

const choiceValueOf = (
  field: TrackerField,
  raw: unknown
): Result.Result<StoredValue, string> => {
  const options = field.options ?? [];
  const match = isString(raw)
    ? options.find(
        (option) => option.toLowerCase() === raw.trim().toLowerCase()
      )
    : undefined;
  return match === undefined
    ? Result.fail(`${field.key} is one of: ${options.join(", ")}`)
    : Result.succeed(match);
};

const checkedOf = <Value extends StoredValue>(
  holds: (raw: unknown) => raw is Value,
  raw: unknown,
  problem: string
): Result.Result<StoredValue, string> =>
  holds(raw) ? Result.succeed(raw) : Result.fail(problem);

export const fieldValueOf = (
  field: TrackerField,
  raw: unknown
): Result.Result<StoredValue, string> => {
  switch (field.type) {
    case "done": {
      return checkedOf(isBoolean, raw, `${field.key} is true or false`);
    }
    case "number":
    case "duration": {
      return amountValueOf(field, raw);
    }
    case "count": {
      return checkedOf(isCount, raw, `${field.key} is a whole number`);
    }
    case "scale": {
      return checkedOf(
        isScale,
        raw,
        `${field.key} is a whole number from ${scaleMinimum} to ${scaleMaximum}`
      );
    }
    case "choice": {
      return choiceValueOf(field, raw);
    }
    case "text": {
      return checkedOf(
        isShortText,
        raw,
        `${field.key} is a text of at most ${maxTextValueCharacters} characters`
      );
    }
    case "time": {
      return checkedOf(isClockTime, raw, `${field.key} is a time as HH:mm`);
    }
    default: {
      return field.type satisfies never;
    }
  }
};

const fieldListText = (fields: readonly TrackerField[]) =>
  fields.map(fieldDescriptionOf).join(", ");

export const fieldDescriptionOf = (field: TrackerField) => {
  const unit = fieldUnitOf(field);
  const details = [
    field.type,
    ...(unit === undefined ? [] : [unit]),
    ...(field.options === undefined ? [] : [field.options.join("/")]),
    ...(field.optional === true ? ["optional"] : []),
  ];
  const label = field.label === undefined ? "" : ` "${field.label}"`;
  return `${field.key}${label} (${details.join(", ")})`;
};

const loggedValuesOf = (
  fields: readonly TrackerField[],
  raw: Readonly<Record<string, unknown>>
) =>
  fields.some(({ key }) => key === doneFieldKey) && !(doneFieldKey in raw)
    ? { ...raw, [doneFieldKey]: true }
    : raw;

export const checkedValuesOf = (
  fields: readonly TrackerField[],
  raw: Readonly<Record<string, unknown>>
): Result.Result<EntryValues, readonly string[]> => {
  const filled = loggedValuesOf(fields, raw);
  const unknownKeys = Object.keys(filled).filter(
    (key) => !fields.some((field) => field.key === key)
  );
  const missing = fields.filter(
    (field) => field.optional !== true && !(field.key in filled)
  );
  const checked = fields.flatMap((field) =>
    field.key in filled
      ? [[field.key, fieldValueOf(field, filled[field.key])] as const]
      : []
  );
  const problems = [
    ...unknownKeys.map(
      (key) => `${key} is not a field; the fields are ${fieldListText(fields)}`
    ),
    ...missing.map(({ key }) => `${key} is missing`),
    ...checked.flatMap(([, value]) =>
      Result.isFailure(value) ? [value.failure] : []
    ),
  ];
  return problems.length > 0
    ? Result.fail(problems)
    : Result.succeed(
        Object.fromEntries(
          checked.flatMap(([key, value]) =>
            Result.isSuccess(value) ? [[key, value.success]] : []
          )
        )
      );
};

const shownValueOf = (field: TrackerField, value: StoredValue): StoredValue => {
  const unit = fieldUnitOf(field);
  if (!isAmount(value) || unit === undefined) {
    return value;
  }
  return Option.match(convertedAmount(value.amount, value.unit, unit), {
    onNone: () => `${value.amount} ${value.unit}`,
    onSome: (amount) => `${roundedAmount(amount)} ${unit}`,
  });
};

const valueInFieldUnitOf = (
  field: TrackerField | undefined,
  value: StoredValue
): StoredValue => {
  const unit = field === undefined ? undefined : fieldUnitOf(field);
  if (!isAmount(value) || unit === undefined) {
    return value;
  }
  return Option.getOrElse(
    convertedAmount(value.amount, value.unit, unit),
    () => value
  );
};

export const valuesInFieldUnitsOf = (
  fields: readonly TrackerField[],
  values: EntryValues
): EntryValues =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      valueInFieldUnitOf(
        fields.find((field) => field.key === key),
        value
      ),
    ])
  );

export const shownValuesOf = (
  fields: readonly TrackerField[],
  values: EntryValues
): EntryValues =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => {
      const field = fields.find((candidate) => candidate.key === key);
      return field === undefined
        ? [key, value]
        : [fieldLabelOf(field), shownValueOf(field, value)];
    })
  );

export const unitProblemOf = (field: TrackerField, unit: string) => {
  if (field.type !== "number" && field.type !== "duration") {
    return Option.some(`${field.key} has no unit`);
  }
  if (field.type === "duration" && !isTimeUnit(unit)) {
    return Option.some(`${field.key} is a duration; use s, min, or h`);
  }
  const current = fieldUnitOf(field);
  return current !== undefined && !canConvert(current, unit)
    ? Option.some(
        `${unit} does not convert from ${current}; known units are ${knownUnits.join(", ")}`
      )
    : Option.none();
};
