import { Result } from "effect";

import { columnsOf } from "./metric-columns.ts";
import { runMetric } from "./metric-engine.ts";
import { metricIdOf } from "./pinned-metric.ts";
import type { PinnedMetric, PinnedQuery } from "./pinned-metric.ts";
import type { RoutineChange } from "./routine-change.ts";
import { maxChoiceOptions, maxTextValueCharacters } from "./tracker-fields.ts";
import type { TrackerField } from "./tracker-fields.ts";
import { volumeKey, workoutDerivedFieldsOf } from "./workout-set.ts";

export const maxPinnedMetrics = maxChoiceOptions;

const doneDays: PinnedMetric = {
  name: "Done days",
  query: { aggregate: "done_rate" },
};

const volume: PinnedMetric = {
  name: "Volume",
  query: { aggregate: "sum", field: volumeKey },
};

const defaultPinnedMetricsOf = (
  fields: readonly TrackerField[]
): readonly PinnedMetric[] =>
  workoutDerivedFieldsOf(fields).some(({ key }) => key === volumeKey)
    ? [doneDays, volume]
    : [doneDays];

export const pinnedMetricsOf = (
  stored: readonly PinnedMetric[] | undefined,
  fields: readonly TrackerField[]
): readonly PinnedMetric[] => stored ?? defaultPinnedMetricsOf(fields);

const anyDay = "2026-01-01";

const engineProblemsOf = (
  query: PinnedQuery,
  fields: readonly TrackerField[]
): readonly string[] => {
  const outcome = runMetric({
    metric: { ...query, groupBy: { period: "week" } },
    fields,
    rows: [],
    today: anyDay,
  });
  switch (outcome._tag) {
    case "Answered": {
      return [];
    }
    case "Invalid": {
      return outcome.problems;
    }
    case "OverLimit":
    case "Unsupported": {
      return [outcome.reason];
    }
    default: {
      return outcome satisfies never;
    }
  }
};

const givesNoNumber = (
  { aggregate, field, derived }: PinnedQuery,
  fields: readonly TrackerField[]
) =>
  aggregate === "last" &&
  field !== undefined &&
  Result.match(columnsOf(fields, derived ?? []), {
    onFailure: () => false,
    onSuccess: (columns) => columns.get(field)?.numeric === false,
  });

const queryProblemsOf = (
  query: PinnedQuery,
  fields: readonly TrackerField[]
): readonly string[] => [
  ...engineProblemsOf(query, fields),
  ...(givesNoNumber(query, fields)
    ? [`last of ${query.field} is not a number`]
    : []),
  ...((query.where ?? []).some(
    ({ value }) =>
      typeof value === "string" && value.length > maxTextValueCharacters
  )
    ? [`a filter value has more than ${maxTextValueCharacters} characters`]
    : []),
];

const isNamed =
  (name: string) =>
  (pinned: PinnedMetric): boolean =>
    metricIdOf(pinned.name) === metricIdOf(name);

const withoutUnpinned = (
  current: readonly PinnedMetric[],
  unpinned: readonly string[]
): Result.Result<readonly PinnedMetric[], readonly string[]> => {
  const problems = unpinned.flatMap((name) =>
    current.some(isNamed(name)) ? [] : [`${name} is not a pinned Metric`]
  );
  return problems.length > 0
    ? Result.fail(problems)
    : Result.succeed(
        current.filter(
          (pinned) => !unpinned.some((name) => isNamed(name)(pinned))
        )
      );
};

const withPinned = (
  current: readonly PinnedMetric[],
  added: readonly PinnedMetric[],
  fields: readonly TrackerField[]
): Result.Result<readonly PinnedMetric[], readonly string[]> => {
  const problems: string[] = [];
  const next = [...current];
  for (const pinned of added) {
    const found = next.some(isNamed(pinned.name))
      ? [
          `${pinned.name} is already pinned; to replace it, unpin it in the same call`,
        ]
      : queryProblemsOf(pinned.query, fields).map(
          (problem) => `${pinned.name}: ${problem}`
        );
    problems.push(...found);
    next.push(pinned);
  }
  if (next.length > maxPinnedMetrics) {
    problems.push(`a Routine has at most ${maxPinnedMetrics} pinned Metrics`);
  }
  return problems.length > 0 ? Result.fail(problems) : Result.succeed(next);
};

export const changedPinnedMetricsOf = (
  stored: readonly PinnedMetric[] | undefined,
  fields: readonly TrackerField[],
  { pin = [], unpin = [] }: Pick<RoutineChange, "pin" | "unpin">
): Result.Result<readonly PinnedMetric[] | undefined, readonly string[]> =>
  pin.length + unpin.length === 0
    ? Result.succeed(stored)
    : Result.flatMap(
        withoutUnpinned(pinnedMetricsOf(stored, fields), unpin),
        (kept) => withPinned(kept, pin, fields)
      );
