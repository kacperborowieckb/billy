import { Option, Predicate } from "effect";
import type { DateTime } from "effect";

import { shownTimeRangeText, shownTimeText } from "./mcp-shown-time.ts";

export const summaryPlaceholderPattern = /\{(?<field>[^{}]*)\}/gu;

export const summaryOptionalPartPattern = /\[(?<part>[^[\]]*)\]/gu;

export const summaryFieldPattern =
  /^[A-Za-z][A-Za-z0-9_]{0,31}(?:\.[A-Za-z][A-Za-z0-9_]{0,31})*$/u;

const maxShownValueLength = 60;

const unknownValue = "...";

const fieldPathSource = summaryFieldPattern.source.slice(1, -1);

const timeMarkPattern = new RegExp(
  `^time:(?<field>${fieldPathSource})(?:@(?<zone>${fieldPathSource}))?$`,
  "u"
);

const rangeMarkPattern = new RegExp(
  `^range:(?<from>${fieldPathSource})-(?<to>${fieldPathSource})(?:@(?<zone>${fieldPathSource}))?$`,
  "u"
);

export type SummaryPlaceholder =
  | { readonly _tag: "Values"; readonly paths: readonly string[] }
  | {
      readonly _tag: "Time";
      readonly field: string;
      readonly zoneField: string | undefined;
    }
  | {
      readonly _tag: "Range";
      readonly from: string;
      readonly to: string;
      readonly zoneField: string | undefined;
    };

export const summaryPathsOf = (placeholder: string) => placeholder.split("|");

export const parsedSummaryPlaceholder = (
  placeholder: string
): SummaryPlaceholder | undefined => {
  const time = timeMarkPattern.exec(placeholder)?.groups;
  if (time !== undefined) {
    return {
      _tag: "Time",
      field: time["field"] ?? "",
      zoneField: time["zone"],
    };
  }
  const range = rangeMarkPattern.exec(placeholder)?.groups;
  if (range !== undefined) {
    return {
      _tag: "Range",
      from: range["from"] ?? "",
      to: range["to"] ?? "",
      zoneField: range["zone"],
    };
  }
  const paths = summaryPathsOf(placeholder);
  return paths.every((path) => summaryFieldPattern.test(path))
    ? { _tag: "Values", paths }
    : undefined;
};

export const shownPathsOf = (placeholder: SummaryPlaceholder) => {
  switch (placeholder._tag) {
    case "Values": {
      return placeholder.paths;
    }
    case "Time": {
      return [placeholder.field];
    }
    case "Range": {
      return [placeholder.from, placeholder.to];
    }
    default: {
      return placeholder satisfies never;
    }
  }
};

const wellFormedPrefix = (text: string, length: number) => {
  const prefix = text.slice(0, length);
  return prefix.isWellFormed() ? prefix : prefix.slice(0, -1);
};

const oneLine = (text: string) => text.replaceAll(/\s+/gu, " ").trim();

const shortened = (text: string) =>
  text.length <= maxShownValueLength
    ? text
    : `${wellFormedPrefix(text, maxShownValueLength)}...`;

export const isScalar = Predicate.or(
  Predicate.isString,
  Predicate.or(Predicate.isNumber, Predicate.isBoolean)
);

export const shownScalar = (value: string | number | boolean) =>
  typeof value === "string"
    ? JSON.stringify(shortened(oneLine(value)))
    : String(value);

const memberOf = (value: unknown, key: string) =>
  typeof value === "object" && value !== null && Object.hasOwn(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;

const valuesAt = (
  value: unknown,
  keys: readonly string[]
): readonly unknown[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item) => valuesAt(item, keys));
  }
  const [key, ...rest] = keys;
  return key === undefined ? [value] : valuesAt(memberOf(value, key), rest);
};

const withOthers = (shown: string, count: number) =>
  count > 1 ? `${shown} and ${count - 1} more` : shown;

type CountedValues = (values: readonly unknown[]) => number;

const everyListItem: CountedValues = (values) => values.length;

const givenValuesOnly: CountedValues = (values) =>
  values.filter((value) => value !== undefined).length;

const firstValueAt = (args: unknown, path: string | undefined) =>
  path === undefined
    ? undefined
    : valuesAt(args, path.split(".")).find(isScalar);

export interface SummaryContext {
  readonly ownerZone: Option.Option<DateTime.TimeZone>;
}

const noContext: SummaryContext = { ownerZone: Option.none() };

const asInput = (value: unknown) =>
  isScalar(value) ? shownScalar(value) : unknownValue;

interface Fill extends SummaryContext {
  readonly countOf: CountedValues;
}

const markedPlaceholderOf = (
  placeholder: SummaryPlaceholder,
  args: unknown,
  { ownerZone, countOf }: Fill
): Option.Option<string> => {
  const settings = (zoneField: string | undefined) => ({
    ownerZone,
    zoneName: firstValueAt(args, zoneField),
  });
  if (placeholder._tag === "Time") {
    return Option.some(
      withOthers(
        shownTimeText(
          firstValueAt(args, placeholder.field),
          settings(placeholder.zoneField),
          asInput
        ),
        countOf(valuesAt(args, placeholder.field.split(".")))
      )
    );
  }
  if (placeholder._tag === "Range") {
    const text = shownTimeRangeText(
      {
        from: firstValueAt(args, placeholder.from),
        to: firstValueAt(args, placeholder.to),
      },
      settings(placeholder.zoneField),
      asInput
    );
    const startCount = countOf(valuesAt(args, placeholder.from.split(".")));
    const endCount = countOf(valuesAt(args, placeholder.to.split(".")));
    return Option.some(
      startCount === endCount
        ? withOthers(text, startCount)
        : `${text} (${withOthers("starts", startCount)}, ${withOthers("ends", endCount)})`
    );
  }
  return Option.none();
};

const foundValuesOf = (placeholder: string, args: unknown) => {
  const parsed = parsedSummaryPlaceholder(placeholder);
  const paths =
    parsed === undefined ? summaryPathsOf(placeholder) : shownPathsOf(parsed);
  return paths.map((path) => valuesAt(args, path.split(".")));
};

const filledPlaceholder = (placeholder: string, args: unknown, fill: Fill) => {
  const { countOf } = fill;
  const parsed = parsedSummaryPlaceholder(placeholder);
  const marked =
    parsed === undefined
      ? Option.none<string>()
      : markedPlaceholderOf(parsed, args, fill);
  if (Option.isSome(marked)) {
    return marked.value;
  }
  const found = foundValuesOf(placeholder, args);
  for (const values of found) {
    const scalars = values.filter(isScalar);
    const shown = scalars.find((value) => value === true) ?? scalars[0];
    if (shown !== undefined) {
      return withOthers(shownScalar(shown), countOf(values));
    }
  }
  return withOthers(unknownValue, Math.max(0, ...found.map(countOf)));
};

const isGiven = (placeholder: string, args: unknown) =>
  foundValuesOf(placeholder, args).some(
    (values) => givenValuesOnly(values) > 0
  );

const filledOptionalPart = (
  part: string,
  args: unknown,
  context: SummaryContext
) =>
  [...part.matchAll(summaryPlaceholderPattern)].some(([, placeholder]) =>
    isGiven(placeholder ?? "", args)
  )
    ? part.replaceAll(
        summaryPlaceholderPattern,
        (_match, placeholder: string) =>
          filledPlaceholder(placeholder, args, {
            ...context,
            countOf: givenValuesOnly,
          })
      )
    : "";

const optionalPartOrPlaceholderPattern = new RegExp(
  `${summaryOptionalPartPattern.source}|${summaryPlaceholderPattern.source}`,
  "gu"
);

export const filledSummaryTemplate = (
  template: string,
  args: unknown,
  context: SummaryContext = noContext
) =>
  template.replaceAll(
    optionalPartOrPlaceholderPattern,
    (_match, part: string | undefined, placeholder: string) =>
      part === undefined
        ? filledPlaceholder(placeholder, args, {
            ...context,
            countOf: everyListItem,
          })
        : filledOptionalPart(part, args, context)
  );
