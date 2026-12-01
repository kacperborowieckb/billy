import { DateTime, Option, Predicate } from "effect";

import { isPinnedMcpTool, mcpCatalogToolOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import type { FingerprintedMcpToolCopy } from "./mcp-tool-fingerprint.ts";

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

const timeFormatChecks: ReadonlyMap<unknown, (value: string) => boolean> =
  new Map([
    [
      "date",
      (value: string) =>
        datePattern.test(value) && startsWithCalendarDay(value),
    ],
    [
      "date-time",
      (value: string) =>
        dateTimePattern.test(value) && startsWithCalendarDay(value),
    ],
    ["time", (value: string) => timePattern.test(value)],
  ]);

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

const refersOrCombines = (declared: Readonly<Record<string, unknown>>) =>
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

const isBoundedByDeclaration = (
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
      return (
        Predicate.isString(value) &&
        timeFormatChecks.get(declared["format"])?.(value) === true
      );
    }
    default: {
      return false;
    }
  }
};

const declarationOf = (
  inputSchema: FingerprintedMcpToolCopy["inputSchema"],
  argument: string
) => {
  const { properties } = inputSchema;
  if (!Predicate.isObject(properties) || !Object.hasOwn(properties, argument)) {
    return;
  }
  const declared = (properties as Record<string, unknown>)[argument];
  return Predicate.isObject(declared)
    ? (declared as Readonly<Record<string, unknown>>)
    : undefined;
};

export interface BoundedMcpCall {
  readonly entry: McpCatalogEntry;
  readonly copy: FingerprintedMcpToolCopy;
  readonly args: Readonly<Record<string, unknown>>;
  readonly isReadId: (id: string) => boolean;
}

export const hasOnlyBoundedMcpArguments = ({
  entry,
  copy,
  args,
  isReadId,
}: BoundedMcpCall) => {
  if (!isPinnedMcpTool(entry, copy)) {
    return false;
  }
  const idArguments: readonly string[] =
    mcpCatalogToolOf(entry, copy.name)?.idArguments ?? [];
  return Object.entries(args).every(([argument, value]) => {
    const declared = declarationOf(copy.inputSchema, argument);
    if (declared === undefined || refersOrCombines(declared)) {
      return false;
    }
    return (
      isBoundedByDeclaration(declared, value) ||
      (idArguments.includes(argument) &&
        declared["type"] === "string" &&
        Predicate.isString(value) &&
        isReadId(value))
    );
  });
};
