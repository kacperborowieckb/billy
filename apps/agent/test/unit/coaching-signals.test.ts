import { Option } from "effect";
import { describe, expect, it } from "vitest";

import { pickDaily, pickForReview } from "../../src/coaching/coaching-pick.ts";
import type {
  PickRequest,
  SignalMemory,
} from "../../src/coaching/coaching-pick.ts";
import { suggestionsOf } from "../../src/coaching/coaching-scan.ts";
import type {
  RoutineSeries,
  SeriesEntry,
} from "../../src/coaching/coaching-series.ts";
import type { CoachingSignal } from "../../src/coaching/coaching-signal.ts";
import {
  logTimeSignalsOf,
  missedWeekdaySignalsOf,
} from "../../src/coaching/friction-signals.ts";
import { newMetricSignalsOf } from "../../src/coaching/new-metric-signals.ts";
import { newsOfEntry } from "../../src/coaching/news-signals.ts";
import { patternSignalsOf } from "../../src/coaching/pattern-signals.ts";
import {
  progressionIncrementOf,
  progressionSignalsOf,
} from "../../src/coaching/progression-signals.ts";
import { isSunday, sundayReviewOf } from "../../src/coaching/sunday-review.ts";
import { targetSignalsOf } from "../../src/coaching/target-signals.ts";
import {
  isWithinRaiseCap,
  raisedTargetOf,
} from "../../src/coaching/target-step.ts";
import { trendSignalsOf } from "../../src/coaching/trend-signals.ts";
import { addDays } from "../../src/routine/routine-period.ts";
import { yesOrNoHabitFields } from "../../src/routine/tracker-fields.ts";
import type { TrackerField } from "../../src/routine/tracker-fields.ts";
import { workoutSetFieldsOf } from "../../src/routine/workout-set.ts";

const today = "2026-12-06";
const thisMonday = "2026-11-30";

const runFields: readonly TrackerField[] = [
  ...yesOrNoHabitFields,
  { key: "distance", type: "number", unit: "km" },
  { key: "time", type: "duration" },
];

const workoutFields: readonly TrackerField[] = [
  ...yesOrNoHabitFields,
  ...workoutSetFieldsOf("kg"),
];

const seriesOf = (over: Partial<RoutineSeries> = {}): RoutineSeries => ({
  routineId: "r1",
  version: 3,
  name: "Run",
  checkInTime: "21:00",
  target: undefined,
  coachingLevel: undefined,
  fields: yesOrNoHabitFields,
  entries: [],
  ...over,
});

const entryOn = (
  period: string,
  values: SeriesEntry["values"] = {},
  over: Partial<SeriesEntry> = {}
): SeriesEntry => ({
  period,
  values: { done: true, ...values },
  origin: "check_in",
  loggedAtLocalTime: "21:05",
  ...over,
});

const weekDays = (weekStart: string, offsets: readonly number[]) =>
  offsets.map((offset) => addDays(weekStart, offset));

const weeksBefore = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    addDays(thisMonday, -7 * (count - index))
  );

const runWeeks = (kmPerWeek: readonly number[]) =>
  weeksBefore(kmPerWeek.length).flatMap((start, index) => [
    entryOn(start, {
      distance: { amount: kmPerWeek[index] ?? 0, unit: "km" },
    }),
  ]);

const sets = (period: string, weight: number, reps: readonly number[]) =>
  reps.map((count) =>
    entryOn(period, {
      exercise: "Bench",
      weight: { amount: weight, unit: "kg" },
      reps: count,
    })
  );

const weeklyRuns = (perWeek: readonly number[]) =>
  weeksBefore(perWeek.length).flatMap((start, index) =>
    weekDays(start, [0, 2]).map((day) =>
      entryOn(day, {
        distance: { amount: (perWeek[index] ?? 0) / 2, unit: "km" },
      })
    )
  );

const wordLogs = (count: number, time: string) =>
  Array.from({ length: count }, (_, index) =>
    entryOn(
      addDays(today, -index - 1),
      {},
      { origin: "words", loggedAtLocalTime: time }
    )
  );

const runs = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    entryOn(addDays(today, -index), {
      distance: { amount: 5, unit: "km" },
      time: { amount: 30, unit: "min" },
    })
  );

const signalOf = (
  kind: CoachingSignal["kind"],
  key: string,
  routineId = "r1"
): CoachingSignal => ({
  kind,
  key,
  routineId,
  numbers: {},
});

const keysOf = (signals: readonly CoachingSignal[]) =>
  signals.map(({ key }) => key);

const cooling = (coolDownUntil: string): ReadonlyMap<string, SignalMemory> =>
  new Map([["a", { state: "rejected", coolDownUntil }]]);

const kindsOf = (signals: readonly CoachingSignal[]) =>
  signals.map(({ kind }) => kind);

describe("target fit", () => {
  const distanceTarget = {
    perWeek: 20,
    field: "distance",
    effectiveFrom: "2026-11-01",
  };

  it("offers a raise of at most 10% after 3 weeks at or over the target", () => {
    const [signal] = targetSignalsOf(
      seriesOf({
        fields: runFields,
        target: distanceTarget,
        entries: runWeeks([20, 21, 25]),
      }),
      today
    );
    expect(signal?.kind).toBe("target_raise");
    expect(signal?.numbers).toMatchObject({ target: 20, suggested: 22 });
    expect(signal?.change?.values).toEqual({
      routineId: "r1",
      version: 3,
      target: { perWeek: 22, field: "distance" },
    });
  });

  it("offers no raise when one of the 3 weeks is under the target", () => {
    expect(
      targetSignalsOf(
        seriesOf({
          fields: runFields,
          target: distanceTarget,
          entries: runWeeks([20, 19.5, 25]),
        }),
        today
      )
    ).toEqual([]);
  });

  it("needs 3 full weeks after the target was set", () => {
    expect(
      targetSignalsOf(
        seriesOf({
          fields: runFields,
          target: { ...distanceTarget, effectiveFrom: weeksBefore(3)[1] ?? "" },
          entries: runWeeks([30, 30, 30]),
        }),
        today
      )
    ).toEqual([]);
  });

  it("never raises a days-a-week target, because one more day is over 10%", () => {
    const entries = weeksBefore(3).flatMap((start) =>
      weekDays(start, [0, 1, 2, 3]).map((day) => entryOn(day))
    );
    expect(
      targetSignalsOf(
        seriesOf({
          target: { perWeek: 4, effectiveFrom: "2026-11-01" },
          entries,
        }),
        today
      )
    ).toEqual([]);
  });

  it("offers to lower a target that was under half for 2 weeks", () => {
    const entries = weeksBefore(2).flatMap((start) =>
      weekDays(start, [0]).map((day) => entryOn(day))
    );
    const [signal] = targetSignalsOf(
      seriesOf({
        target: { perWeek: 5, effectiveFrom: "2026-11-01" },
        entries,
      }),
      today
    );
    expect(signal?.kind).toBe("target_lower");
    expect(signal?.numbers).toMatchObject({ target: 5, suggested: 1 });
    expect(signal?.change?.choiceName).toBe("Lower to 1");
  });

  it("does not lower a target at exactly half", () => {
    const entries = weeksBefore(2).flatMap((start) =>
      weekDays(start, [0, 1]).map((day) => entryOn(day))
    );
    expect(
      targetSignalsOf(
        seriesOf({
          target: { perWeek: 4, effectiveFrom: "2026-11-01" },
          entries,
        }),
        today
      )
    ).toEqual([]);
  });
});

describe("the health cap", () => {
  it.each([
    { target: 20, raised: 22 },
    { target: 5, raised: 5.5 },
    { target: 9, raised: 9.5 },
    { target: 100, raised: 110 },
  ])("raises a target of $target to $raised", ({ target, raised }) => {
    const measure = { _tag: "Sum", key: "distance", unit: "km" } as const;
    const suggested = raisedTargetOf(measure, target);
    expect(suggested).toEqual(Option.some(raised));
    expect(isWithinRaiseCap(target, raised)).toBe(true);
  });

  it("refuses a step over 10%", () => {
    expect(isWithinRaiseCap(20, 22.5)).toBe(false);
  });

  it.each([
    { weight: 80, unit: "kg", increment: 2.5 },
    { weight: 20, unit: "kg", increment: 2 },
    { weight: 4, unit: "kg", increment: 0 },
    { weight: 135, unit: "lb", increment: 5 },
    { weight: 30, unit: "lb", increment: 3 },
  ])(
    "adds $increment $unit to a weight of $weight",
    ({ weight, unit, increment }) => {
      expect(progressionIncrementOf(weight, unit)).toBe(increment);
    }
  );
});

describe("progression", () => {
  it("suggests +2.5 kg after all reps at a weight in 2 sessions", () => {
    const [signal] = progressionSignalsOf(
      seriesOf({
        fields: workoutFields,
        entries: [
          ...sets("2026-12-01", 80, [5, 5, 5]),
          ...sets("2026-12-04", 80, [5, 5, 6]),
        ],
      })
    );
    expect(signal?.numbers).toMatchObject({
      exercise: "bench",
      weight: 80,
      reps: 5,
      suggested: 82.5,
    });
  });

  it("needs 2 sessions", () => {
    expect(
      progressionSignalsOf(
        seriesOf({
          fields: workoutFields,
          entries: sets("2026-12-01", 80, [5, 5]),
        })
      )
    ).toEqual([]);
  });

  it("waits when a set at the weight missed reps", () => {
    expect(
      progressionSignalsOf(
        seriesOf({
          fields: workoutFields,
          entries: [
            ...sets("2026-12-01", 80, [5, 5, 5]),
            ...sets("2026-12-04", 80, [5, 4, 5]),
          ],
        })
      )
    ).toEqual([]);
  });
});

describe("trends", () => {
  it("finds a rise of 20% or more over 6 weeks", () => {
    const [signal] = trendSignalsOf(
      seriesOf({
        fields: runFields,
        entries: weeklyRuns([10, 10, 10, 12, 12, 13]),
      }),
      today
    );
    expect(signal?.numbers).toMatchObject({
      direction: "rise",
      earlyWeeklyAverage: 10,
      changePercent: 23,
    });
  });

  it("finds a plateau of a summed field", () => {
    const [signal] = trendSignalsOf(
      seriesOf({
        fields: runFields,
        entries: weeklyRuns([10, 10, 10, 10, 10, 10.1]),
      }),
      today
    );
    expect(signal?.numbers["direction"]).toBe("plateau");
  });

  it("says nothing for a change under 20%", () => {
    expect(
      trendSignalsOf(
        seriesOf({
          fields: runFields,
          entries: weeklyRuns([10, 10, 10, 11, 11, 11]),
        }),
        today
      )
    ).toEqual([]);
  });

  it("needs at least 8 entries in the 6 weeks", () => {
    const sparse = weeksBefore(6).map((start, index) =>
      entryOn(start, { distance: { amount: index < 3 ? 10 : 20, unit: "km" } })
    );
    expect(
      trendSignalsOf(seriesOf({ fields: runFields, entries: sparse }), today)
    ).toEqual([]);
  });
});

describe("friction", () => {
  it("finds a weekday that is often missed", () => {
    const entries = weeksBefore(8).flatMap((start) =>
      weekDays(start, [0, 1, 2, 3, 5, 6]).map((day) => entryOn(day))
    );
    const [signal] = missedWeekdaySignalsOf(seriesOf({ entries }), today);
    expect(signal?.numbers).toMatchObject({
      weekday: "Friday",
      missed: 8,
      of: 8,
      otherDaysDonePercent: 100,
    });
  });

  it("needs 8 weeks of records", () => {
    const entries = weeksBefore(7).flatMap((start) =>
      weekDays(start, [0, 1, 2, 3, 5, 6]).map((day) => entryOn(day))
    );
    expect(missedWeekdaySignalsOf(seriesOf({ entries }), today)).toEqual([]);
  });

  it("says nothing when the other days are mostly missed too", () => {
    const entries = weeksBefore(8).flatMap((start) =>
      weekDays(start, [0, 1]).map((day) => entryOn(day))
    );
    expect(missedWeekdaySignalsOf(seriesOf({ entries }), today)).toEqual([]);
  });

  it("offers to move the check-in to the usual log time", () => {
    const [signal] = logTimeSignalsOf(
      seriesOf({ entries: [...wordLogs(7, "07:10"), ...wordLogs(1, "21:10")] }),
      today
    );
    expect(signal?.numbers).toMatchObject({
      usualLogTime: "07:00",
      logsAway: 7,
    });
    expect(signal?.change?.values).toEqual({
      routineId: "r1",
      version: 3,
      checkInTime: "07:00",
    });
  });

  it("needs 8 logs in words", () => {
    expect(
      logTimeSignalsOf(seriesOf({ entries: wordLogs(7, "07:10") }), today)
    ).toEqual([]);
  });

  it("says nothing when the logs are near the check-in", () => {
    expect(
      logTimeSignalsOf(seriesOf({ entries: wordLogs(10, "20:00") }), today)
    ).toEqual([]);
  });
});

describe("new Metrics", () => {
  it("offers pace when distance and time have 5 entries", () => {
    expect(
      newMetricSignalsOf(seriesOf({ fields: runFields, entries: runs(5) })).map(
        ({ key }) => key
      )
    ).toEqual(["new_metric:r1:pace"]);
  });

  it("waits for 5 entries", () => {
    expect(
      newMetricSignalsOf(seriesOf({ fields: runFields, entries: runs(4) }))
    ).toEqual([]);
  });
});

describe("patterns across Trackers", () => {
  const days = Array.from({ length: 56 }, (_, index) =>
    addDays(today, -56 + index)
  );
  const gymDays = days.filter((_, index) => index % 2 === 0);

  it("finds a pattern with enough days and a large effect", () => {
    const gym = seriesOf({
      routineId: "gym",
      name: "Gym",
      entries: gymDays.map((day) => entryOn(day)),
    });
    const reading = seriesOf({
      routineId: "read",
      name: "Read",
      entries: days
        .filter((day, index) => gymDays.includes(day) || index % 6 === 1)
        .map((day) => entryOn(day)),
    });
    const [signal] = patternSignalsOf([reading, gym], today);
    expect(signal).toMatchObject({
      routineId: "read",
      otherRoutineId: "gym",
      numbers: {
        donePercentOnOtherDays: 100,
        daysWithOther: 28,
        daysWithoutOther: 28,
      },
    });
  });

  it("needs a difference of 25 points", () => {
    const gym = seriesOf({
      routineId: "gym",
      entries: gymDays.map((day) => entryOn(day)),
    });
    const reading = seriesOf({
      routineId: "read",
      entries: days
        .filter((_, index) => index % 3 === 0)
        .map((day) => entryOn(day)),
    });
    expect(patternSignalsOf([reading, gym], today)).toEqual([]);
  });

  it("needs 10 days in each group", () => {
    const shortDays = days.slice(-15);
    const gym = seriesOf({
      routineId: "gym",
      entries: shortDays
        .filter((_, index) => index % 2 === 0)
        .map((day) => entryOn(day)),
    });
    const reading = seriesOf({
      routineId: "read",
      entries: shortDays
        .filter((_, index) => index % 2 === 0)
        .map((day) => entryOn(day)),
    });
    expect(patternSignalsOf([reading, gym], today)).toEqual([]);
  });
});

describe("news after an entry", () => {
  it("names a new best after 3 earlier values", () => {
    const earlier = [5, 6, 5.5].map((amount, index) =>
      entryOn(addDays(today, -index - 1), { distance: { amount, unit: "km" } })
    );
    const latest = entryOn(today, { distance: { amount: 7000, unit: "m" } });
    const series = seriesOf({
      fields: runFields,
      entries: [...earlier, latest],
    });
    const best = newsOfEntry(series, latest).find(
      ({ kind }) => kind === "best"
    );
    expect(best?.numbers).toMatchObject({
      field: "distance",
      value: 7,
      previous: 6,
    });
  });

  it("names no best with fewer than 3 earlier values", () => {
    const earlier = [5, 6].map((amount, index) =>
      entryOn(addDays(today, -index - 1), { distance: { amount, unit: "km" } })
    );
    const latest = entryOn(today, { distance: { amount: 9, unit: "km" } });
    const series = seriesOf({
      fields: runFields,
      entries: [...earlier, latest],
    });
    expect(kindsOf(newsOfEntry(series, latest))).not.toContain("best");
  });

  it("names a streak of 7 and a count of 10", () => {
    const entries = Array.from({ length: 10 }, (_, index) =>
      entryOn(addDays(today, -9 + index))
    );
    const latest = entries.at(-1) ?? entryOn(today);
    expect(kindsOf(newsOfEntry(seriesOf({ entries }), latest))).toEqual([
      "count_milestone",
    ]);
    const week = entries.slice(-7);
    expect(newsOfEntry(seriesOf({ entries: week }), latest)).toMatchObject([
      { kind: "streak_milestone", numbers: { streak: 7 } },
    ]);
  });
});

describe("the pick", () => {
  const candidates = [
    signalOf("target_lower", "a"),
    signalOf("progression", "b"),
    signalOf("trend", "c", "r2"),
    signalOf("new_metric", "d"),
  ];
  const now = "2026-12-06T18:00:00.000Z";
  const requestOf = (over: Partial<PickRequest> = {}): PickRequest => ({
    candidates,
    memory: new Map(),
    mutedKinds: [],
    ownerLevel: "active",
    routineLevels: new Map(),
    sentToday: 0,
    now,
    ...over,
  });

  it("sends at most 1 suggestion a day with active", () => {
    expect(keysOf(pickDaily(requestOf()))).toEqual(["a"]);
    expect(pickDaily(requestOf({ sentToday: 1 }))).toEqual([]);
  });

  it("sends at most 3 with strong and none with light or off", () => {
    expect(keysOf(pickDaily(requestOf({ ownerLevel: "strong" })))).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(pickDaily(requestOf({ ownerLevel: "light" }))).toEqual([]);
    expect(pickDaily(requestOf({ ownerLevel: "off" }))).toEqual([]);
  });

  it("lets the level of a Routine win for its signals", () => {
    expect(
      keysOf(
        pickDaily(
          requestOf({
            ownerLevel: "off",
            routineLevels: new Map([["r2", "strong"]]),
          })
        )
      )
    ).toEqual(["c"]);
  });

  it("skips a muted kind", () => {
    expect(
      keysOf(pickDaily(requestOf({ mutedKinds: ["target_lower"] })))
    ).toEqual(["b"]);
  });

  it("waits 4 weeks before a rejected or ignored key comes again", () => {
    expect(
      keysOf(
        pickDaily(requestOf({ memory: cooling("2027-01-03T18:00:00.000Z") }))
      )
    ).toEqual(["b"]);
    expect(
      keysOf(
        pickDaily(requestOf({ memory: cooling("2026-12-06T17:00:00.000Z") }))
      )
    ).toEqual(["a"]);
  });

  it("offers a new Metric only once", () => {
    const sent: ReadonlyMap<string, SignalMemory> = new Map([
      ["d", { state: "ignored", coolDownUntil: "2026-01-01T00:00:00.000Z" }],
    ]);
    const request = requestOf({
      ownerLevel: "strong",
      candidates: [signalOf("new_metric", "d")],
      memory: sent,
    });
    expect(pickDaily(request)).toEqual([]);
  });

  it("gives the Sunday review its one suggestion also with light", () => {
    expect(pickForReview(requestOf({ ownerLevel: "light" }))?.key).toBe("a");
    expect(pickForReview(requestOf({ ownerLevel: "off" }))).toBeUndefined();
  });
});

describe("the scan and the Sunday review", () => {
  const lowTarget = seriesOf({
    target: { perWeek: 5, effectiveFrom: "2026-11-01" },
    entries: [
      ...weeksBefore(2).map((start) => entryOn(start)),
      entryOn("2026-12-01"),
      entryOn("2026-12-02"),
    ],
  });

  it("ranks a target change first", () => {
    expect(kindsOf(suggestionsOf([lowTarget], today))[0]).toBe("target_lower");
  });

  it("knows Sunday", () => {
    expect(isSunday(today)).toBe(true);
    expect(isSunday("2026-12-05")).toBe(false);
  });

  it("builds the numbers of the week in code", () => {
    const review = sundayReviewOf([lowTarget], today);
    expect(review.routines).toEqual([
      {
        routineId: "r1",
        name: "Run",
        doneDays: 2,
        daysSoFar: 7,
        streak: 0,
        measure: "done days",
        unit: "days",
        thisWeek: 2,
        lastWeek: 1,
        target: { perWeek: 5, thisWeek: 2, unit: "days", hit: false },
      },
    ]);
    expect(review.focus?.series.routineId).toBe("r1");
    expect(review.focus?.lowerTarget).toMatchObject({
      _tag: "Some",
      value: { numbers: { suggested: 2 } },
    });
  });
});
