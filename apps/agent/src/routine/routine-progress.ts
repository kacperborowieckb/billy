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
import type { GroupValue } from "./metric-answer.ts";
import { periodGroupOf } from "./metric-groups.ts";
import type { PeriodGroup } from "./metric.ts";
import { pinnedMetricsOf } from "./pinned-metrics.ts";
import type { PinnedMetric } from "./pinned-metrics.ts";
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

const seriesOf = (
  groups: readonly GroupValue[],
  shownGroups: readonly string[],
  pinned: PinnedMetric
) => {
  const byGroup = new Map(groups.map((value) => [value.group, value]));
  const values = shownGroups.map((group) =>
    pinned.numberOf(byGroup.get(group))
  );
  return values.every((value) => value !== null) ? values : [];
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

const windowOf = Effect.fnUntraced(function* windowOf(
  { routineId, pinned, to }: PinnedMetricOfRoutine,
  window: Window
) {
  const routines = yield* Routines;
  const from = window.fromOf(to);
  const result = yield* routines.answerMetric({
    routineId,
    metric: { ...pinned.metric, from, to, groupBy: { period: window.group } },
    today: to,
  });
  if (result._tag !== "Ran" || result.outcome._tag !== "Answered") {
    return Option.none<MetricWindow>();
  }
  const answered = result.outcome.answer.result;
  const shownGroups = [
    ...new Set(
      periodsFrom(from, to).map((day) => periodGroupOf(window.group, day))
    ),
  ];
  const values =
    "groups" in answered ? seriesOf(answered.groups, shownGroups, pinned) : [];
  return values.length < minimumTrendPoints
    ? Option.none<MetricWindow>()
    : Option.some<MetricWindow>({
        label: window.label,
        values,
        delta: deltaText(values, window.previousName),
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
  return shown.length === 0
    ? Option.none<PinnedMetricView>()
    : Option.some<PinnedMetricView>({
        metricId: pinned.metricId,
        name: pinned.name,
        unit: pinned.unit,
        windows: shown,
      });
});

const routineProgressOf = Effect.fnUntraced(function* routineProgressOf(
  routine: StoredRoutine,
  to: string
) {
  const metrics = yield* Effect.forEach(
    pinnedMetricsOf(fieldsOfRoutine(routine)),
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
