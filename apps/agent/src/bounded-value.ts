import { DateTime, Option, Predicate } from "effect";

import { localDueTimePattern } from "./time/local-due-time.ts";

const date = String.raw`\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])`;
const time = String.raw`(?:[01]\d|2[0-3]):[0-5]\d:(?:[0-5]\d|60)(?:\.\d{1,3})?`;
const offset = String.raw`(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)`;

const datePattern = new RegExp(`^${date}$`, "u");
const dateTimePattern = new RegExp(`^${date}T${time}${offset}?$`, "u");
const timePattern = new RegExp(`^${time}${offset}?$`, "u");

const startsWithCalendarDay = (value: string) => {
  const day = value.slice(0, "YYYY-MM-DD".length);
  return DateTime.make(day).pipe(
    Option.map(DateTime.formatIsoDateUtc),
    Option.contains(day)
  );
};

export const timeFormats = ["date", "date-time", "time"] as const;

export type TimeFormat = (typeof timeFormats)[number];

const timeFormatChecks: Readonly<
  Record<TimeFormat, (value: string) => boolean>
> = {
  date: (value) => datePattern.test(value) && startsWithCalendarDay(value),
  "date-time": (value) =>
    dateTimePattern.test(value) && startsWithCalendarDay(value),
  time: (value) => timePattern.test(value),
};

const isTimeFormat = (format: unknown): format is TimeFormat =>
  timeFormats.includes(format as TimeFormat);

export const isTimeOfFormat = (format: TimeFormat, value: unknown) =>
  Predicate.isString(value) && timeFormatChecks[format](value);

const combiningKeywords = [
  "$ref",
  "$dynamicRef",
  "$recursiveRef",
  "allOf",
  "anyOf",
  "oneOf",
  "not",
  "if",
] as const;

export const refersOrCombines = (declared: Readonly<Record<string, unknown>>) =>
  combiningKeywords.some((keyword) => Object.hasOwn(declared, keyword));

const isScalar = (value: unknown) =>
  Predicate.isString(value) ||
  Predicate.isNumber(value) ||
  Predicate.isBoolean(value) ||
  value === null;

const allowedValuesOf = (declared: Readonly<Record<string, unknown>>) => {
  if (Object.hasOwn(declared, "const")) {
    return [declared["const"]];
  }
  return Array.isArray(declared["enum"]) ? declared["enum"] : undefined;
};

export const isBoundedByDeclaration = (
  declared: Readonly<Record<string, unknown>>,
  value: unknown
) => {
  const allowed = allowedValuesOf(declared);
  if (allowed !== undefined) {
    return isScalar(value) && allowed.includes(value);
  }
  switch (declared["type"]) {
    case "boolean": {
      return Predicate.isBoolean(value);
    }
    case "integer": {
      return Number.isInteger(value);
    }
    case "number": {
      return Number.isFinite(value);
    }
    case "string": {
      const { format } = declared;
      return isTimeFormat(format) && isTimeOfFormat(format, value);
    }
    default: {
      return false;
    }
  }
};

const uuidPattern =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|f{8}-f{4}-f{4}-f{4}-f{12})$/iu;

type SchemaNode = Readonly<Record<string, unknown>>;

export interface BoundedPart {
  readonly kept: unknown;
  readonly complete: boolean;
}

const removed: BoundedPart = { kept: undefined, complete: false };

const maxSchemaDepth = 8;

const definitionOf = (root: SchemaNode, reference: unknown) => {
  if (!Predicate.isString(reference)) {
    return;
  }
  const { group, name } =
    /^#\/(?<group>\$defs|definitions)\/(?<name>[^/]+)$/u.exec(reference)
      ?.groups ?? {};
  const definitions = group === undefined ? undefined : root[group];
  return name !== undefined &&
    Predicate.isObject(definitions) &&
    Predicate.isObject(definitions[name])
    ? definitions[name]
    : undefined;
};

const fixedShapePatterns: readonly RegExp[] = [localDueTimePattern];

const isFixedShapeValue = (declared: SchemaNode, value: unknown) =>
  Predicate.isString(value) &&
  ((declared["format"] === "uuid" && uuidPattern.test(value)) ||
    fixedShapePatterns.some(
      (pattern) => declared["pattern"] === pattern.source && pattern.test(value)
    ));

const isEmptyPart = ({ kept, complete }: BoundedPart) =>
  !complete && Predicate.isObject(kept) && Object.keys(kept).length === 0;

const boundedObjectOf = (
  declared: SchemaNode,
  value: Readonly<Record<string, unknown>>,
  boundedOf: (schema: unknown, value: unknown) => BoundedPart
): BoundedPart => {
  const { properties } = declared;
  if (!Predicate.isObject(properties)) {
    return removed;
  }
  const kept: Record<string, unknown> = {};
  let complete = true;
  for (const [key, field] of Object.entries(value)) {
    const part = Object.hasOwn(properties, key)
      ? boundedOf(properties[key], field)
      : removed;
    complete &&= part.complete;
    if (part.kept !== undefined && !isEmptyPart(part)) {
      kept[key] = part.kept;
    }
  }
  return { kept, complete };
};

const boundedArrayOf = (
  declared: SchemaNode,
  value: readonly unknown[],
  boundedOf: (schema: unknown, value: unknown) => BoundedPart
): BoundedPart => {
  if (!Predicate.isObject(declared["items"])) {
    return removed;
  }
  return value.every((item) => boundedOf(declared["items"], item).complete)
    ? { kept: value, complete: true }
    : removed;
};

const keptSizeOf = ({ kept }: BoundedPart) =>
  Predicate.isObject(kept) ? Object.keys(kept).length : 0;

const mostKeptOf = (parts: readonly BoundedPart[]): BoundedPart =>
  parts.find(({ complete }) => complete) ??
  parts
    .filter(({ kept }) => kept !== undefined)
    .toSorted((first, second) => keptSizeOf(second) - keptSizeOf(first))
    .at(0) ??
  removed;

export const boundedPartOf = (root: unknown, input: unknown): BoundedPart => {
  if (!Predicate.isObject(root)) {
    return removed;
  }
  const boundedOf = (
    schema: unknown,
    value: unknown,
    depth: number
  ): BoundedPart => {
    if (!Predicate.isObject(schema) || depth > maxSchemaDepth) {
      return removed;
    }
    const next = (inner: unknown, innerValue: unknown) =>
      boundedOf(inner, innerValue, depth + 1);
    const referenced = definitionOf(root, schema["$ref"]);
    if (referenced !== undefined) {
      return next(referenced, value);
    }
    const branches = schema["anyOf"] ?? schema["oneOf"];
    if (Array.isArray(branches)) {
      return mostKeptOf(branches.map((branch) => next(branch, value)));
    }
    if (refersOrCombines(schema)) {
      return removed;
    }
    if (value === null && schema["type"] === "null") {
      return { kept: null, complete: true };
    }
    if (
      isBoundedByDeclaration(schema, value) ||
      isFixedShapeValue(schema, value)
    ) {
      return { kept: value, complete: true };
    }
    if (Array.isArray(value)) {
      return schema["type"] === "array"
        ? boundedArrayOf(schema, value, next)
        : removed;
    }
    return Predicate.isObject(value) && schema["type"] === "object"
      ? boundedObjectOf(
          schema,
          value as Readonly<Record<string, unknown>>,
          next
        )
      : removed;
  };
  return boundedOf(root, input, 0);
};
