import type {
  MetricWindow,
  PinnedMetricView,
  ProgressFrame,
  RoutineProgress,
} from "@repo/contracts/routine-progress";
import { minimumTrendPoints } from "@repo/contracts/routine-progress";
import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import type { AggregateValue, GroupValue } from "./metric-answer.ts";
import { periodGroupOf } from "./metric-groups.ts";
import type { Aggregate, PeriodGroup } from "./metric.ts";
import { metricIdOf } from "./pinned-metric.ts";
import type { PinnedMetric } from "./pinned-metric.ts";
import { pinnedMetricsOf } from "./pinned-metrics.ts";
import {
  addDays,
  localPeriodOf,
  loggedPeriodOf,
  periodsFrom,
  weekStartOf,
} from "./routine-period.ts";
import { fieldsOfRoutine } from "./routine-tracker.ts";
import { Routines } from "./routines.ts";
import type { StoredRoutine } from "./routines.ts";
import { roundedAmount } from "./units.ts";

interface Window {
  readonly label: string;
  readonly group: PeriodGroup;
  readonly previousName: string;
  readonly fromOf: (today: string) => string;
}

const shownWeeks = 8;

const shownMonths = 6;

const monthsBefore = (period: string, months: number) => {
  const [year = 0, month = 1] = period.split("-").map(Number);
  const index = year * 12 + month - 1 - months;
  const shownMonth = String((index % 12) + 1).padStart(2, "0");
  return `${Math.floor(index / 12)}-${shownMonth}-01`;
};

export const weekWindow: Window = {
  label: "Week",
  group: "week",
  previousName: "last week",
  fromOf: (today) => addDays(weekStartOf(today), -7 * (shownWeeks - 1)),
};

export const monthWindow: Window = {
  label: "Month",
  group: "month",
  previousName: "last month",
  fromOf: (today) => monthsBefore(today, shownMonths - 1),
};

const progressWindows: readonly Window[] = [weekWindow, monthWindow];

export const deltaText = (values: readonly number[], previousName: string) => {
  const difference = roundedAmount((values.at(-1) ?? 0) - (values.at(-2) ?? 0));
  if (difference === 0) {
    return `Same as ${previousName}`;
  }
  return `${difference > 0 ? "+" : ""}${difference} vs ${previousName}`;
};

const doneDaysUnit = "days";

const zeroWithNoEntries: ReadonlySet<Aggregate> = new Set([
  "sum",
  "count",
  "distinct_count",
]);

const numberOf = (
  aggregate: Aggregate,
  value: AggregateValue | undefined
): number | null => {
  if (aggregate === "done_rate") {
    return value?.doneDays ?? null;
  }
  if (value === undefined) {
    return zeroWithNoEntries.has(aggregate) ? 0 : null;
  }
  return typeof value.value === "number" ? value.value : null;
};

const numbersOf = (
  groups: readonly GroupValue[],
  shownGroups: readonly string[],
  aggregate: Aggregate
) => {
  const byGroup = new Map(groups.map((value) => [value.group, value]));
  return shownGroups.map((group) => numberOf(aggregate, byGroup.get(group)));
};

export const trendOf = (
  numbers: readonly (number | null)[],
  { group, previousName }: Pick<Window, "group" | "previousName">
) => {
  const values = numbers.filter((value) => value !== null);
  const endsWithAGap = numbers.slice(-minimumTrendPoints).includes(null);
  return {
    values,
    delta: deltaText(
      values,
      endsWithAGap ? `the earlier ${group} with entries` : previousName
    ),
  };
};

const today = Effect.fnUntraced(function* today(
  behavior: Pick<BehaviorConfig, "defaultTimeZone">
) {
  const now = yield* DateTime.now;
  return Option.match(yield* ownerTimeZone(behavior), {
    onNone: () => localPeriodOf(now, DateTime.zoneMakeOffset(0)),
    onSome: (timeZone) => loggedPeriodOf(now, timeZone),
  });
});

interface PinnedMetricOfRoutine {
  readonly routineId: string;
  readonly pinned: PinnedMetric;
  readonly to: string;
}

interface AnsweredWindow {
  readonly window: MetricWindow;
  readonly unit: string;
}

const windowOf = Effect.fnUntraced(function* windowOf(
  { routineId, pinned, to }: PinnedMetricOfRoutine,
  window: Window
) {
  const routines = yield* Routines;
  const from = window.fromOf(to);
  const result = yield* routines.answerMetric({
    routineId,
    metric: { ...pinned.query, from, to, groupBy: { period: window.group } },
    today: to,
  });
  if (result._tag !== "Ran" || result.outcome._tag !== "Answered") {
    return Option.none<AnsweredWindow>();
  }
  const { answer } = result.outcome;
  const shownGroups = [
    ...new Set(
      periodsFrom(from, to).map((day) => periodGroupOf(window.group, day))
    ),
  ];
  const { aggregate } = pinned.query;
  const numbers =
    "groups" in answer.result
      ? numbersOf(answer.result.groups, shownGroups, aggregate)
      : [];
  const { values, delta } = trendOf(numbers, window);
  return values.length < minimumTrendPoints
    ? Option.none<AnsweredWindow>()
    : Option.some<AnsweredWindow>({
        window: { label: window.label, values, delta },
        unit: aggregate === "done_rate" ? doneDaysUnit : (answer.unit ?? ""),
      });
});

const metricViewOf = Effect.fnUntraced(function* metricViewOf(
  routineId: string,
  pinned: PinnedMetric,
  to: string
) {
  const windows = yield* Effect.forEach(progressWindows, (window) =>
    windowOf({ routineId, pinned, to }, window)
  );
  const shown = windows.flatMap(Option.toArray);
  return Option.map(
    Option.fromNullishOr(shown[0]),
    ({ unit }): PinnedMetricView => ({
      metricId: metricIdOf(pinned.name),
      name: pinned.name,
      unit,
      windows: shown.map(({ window }) => window),
    })
  );
});

const routineProgressOf = Effect.fnUntraced(function* routineProgressOf(
  routine: StoredRoutine,
  to: string
) {
  const metrics = yield* Effect.forEach(
    pinnedMetricsOf(routine.pinnedMetrics, fieldsOfRoutine(routine)),
    (pinned) => metricViewOf(routine.routineId, pinned, to)
  );
  return {
    routineId: routine.routineId,
    name: routine.name,
    state: routine.state,
    ...(routine.heldUntil === undefined
      ? {}
      : { heldUntil: routine.heldUntil }),
    metrics: metrics.flatMap(Option.toArray),
  } satisfies RoutineProgress;
});

export const progressFrame = Effect.fnUntraced(function* progressFrame(
  behavior: Pick<BehaviorConfig, "defaultTimeZone">
) {
  const routines = yield* Routines;
  const to = yield* today(behavior);
  const shown = yield* Effect.forEach(yield* routines.list, (routine) =>
    routineProgressOf(routine, to)
  );
  return { _tag: "Progress", routines: shown } satisfies ProgressFrame;
});
