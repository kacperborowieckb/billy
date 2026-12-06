import { DateTime, Effect, Option } from "effect";

import { addDays, weekStartOf } from "../routine/routine-period.ts";
import type { Routines, StoredRoutine } from "../routine/routines.ts";
import { effectiveLevelOf, sendsEntryNews } from "./coaching-level.ts";
import type { CoachingLevel } from "./coaching-level.ts";
import { readSeriesOf } from "./coaching-plan.ts";
import { targetMeasureOf, weekValueOf } from "./coaching-series.ts";
import type { RoutineSeries } from "./coaching-series.ts";
import type { CoachingSignal, CoachingSignalKind } from "./coaching-signal.ts";
import { newsOfEntry } from "./news-signals.ts";
import { targetText } from "./target-signals.ts";

export const newsHistoryDays = 3650;

export interface EntryNewsRequest {
  readonly routines: Pick<Routines["Service"], "confirmedEntriesSince">;
  readonly routine: StoredRoutine;
  readonly entryId: string;
  readonly period: string;
  readonly ownerLevel: CoachingLevel;
  readonly mutedKinds: readonly CoachingSignalKind[];
}

const unitSuffix = (unit: unknown) =>
  typeof unit === "string" && unit !== "" ? ` ${unit}` : "";

export const newsLineOf = ({ kind, numbers }: CoachingSignal) => {
  switch (kind) {
    case "best": {
      const what = numbers["exercise"] ?? numbers["field"];
      return `New best: ${what} ${numbers["value"]}${unitSuffix(numbers["unit"])} (before: ${numbers["previous"]}).`;
    }
    case "streak_milestone": {
      return `${numbers["streak"]} days in a row.`;
    }
    case "count_milestone": {
      return `${numbers["doneDays"]} days done in total.`;
    }
    default: {
      return "";
    }
  }
};

const targetLineOf = (series: RoutineSeries, period: string) => {
  const { target } = series;
  if (target === undefined) {
    return [];
  }
  const measure = targetMeasureOf(target, series);
  const thisWeek = weekValueOf(series, measure, weekStartOf(period));
  return [`Target ${targetText(target.perWeek, measure)}: ${thisWeek} so far.`];
};

export const entryNewsOf = Effect.fnUntraced(function* entryNewsOf({
  routines,
  routine,
  entryId,
  period,
  ownerLevel,
  mutedKinds,
}: EntryNewsRequest) {
  if (!sendsEntryNews(effectiveLevelOf(ownerLevel, routine.coachingLevel))) {
    return [];
  }
  const series = yield* readSeriesOf(routines, routine, {
    from: addDays(period, -newsHistoryDays),
    timeZone: DateTime.zoneMakeOffset(0),
  });
  const entry = Option.fromNullishOr(
    series.entries.find((candidate) => candidate.entryId === entryId)
  );
  if (Option.isNone(entry)) {
    return [];
  }
  return [
    ...newsOfEntry(series, entry.value)
      .filter(({ kind }) => !mutedKinds.includes(kind))
      .map(newsLineOf),
    ...targetLineOf(series, period),
  ];
});
