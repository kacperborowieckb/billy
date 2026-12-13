import { DateTime } from "effect";
import { describe, expect, it } from "vitest";

import type { FollowUpGroup } from "../../src/night-review/follow-up-habit-values.ts";
import {
  followUpPatternsOf,
  localGroupsOf,
} from "../../src/night-review/follow-up-patterns.ts";
import type { ClearFollowUp } from "../../src/night-review/follow-up-patterns.ts";

const warsaw = DateTime.zoneMakeNamedUnsafe("Europe/Warsaw");
const newYork = DateTime.zoneMakeNamedUnsafe("America/New_York");

const monday = "2026-11-30";
const saturday = "2026-12-05";

interface Sent {
  readonly day?: string;
  readonly time: string;
  readonly useful: number;
  readonly notUseful: number;
  readonly timeZone?: DateTime.TimeZone;
}

const sent = ({
  day = monday,
  time,
  useful,
  notUseful,
  timeZone = warsaw,
}: Sent): readonly ClearFollowUp[] =>
  Array.from({ length: useful + notUseful }, (_, index) => ({
    sentAt: DateTime.makeUnsafe(`${day}T${time}:00Z`),
    timeZone,
    useful: index < useful,
  }));

const habitsOf = (followUps: readonly ClearFollowUp[]) =>
  Object.fromEntries(
    followUpPatternsOf(followUps).map(({ group, supportedHabits }) => [
      group,
      supportedHabits,
    ])
  ) satisfies Partial<Record<FollowUpGroup, readonly string[]>>;

const morning = "08:00";
const evening = "18:00";

describe("the patterns of follow-up labels", () => {
  it("need 10 clear labels in the group and 10 in the others", () => {
    const tenGood = sent({ time: morning, useful: 10, notUseful: 0 });
    const tenBad = sent({ time: evening, useful: 0, notUseful: 10 });

    expect(habitsOf([...tenGood, ...tenBad])).toEqual({
      morning: ["prefer"],
      evening: ["avoid", "fewer"],
    });
    expect(habitsOf([...tenGood.slice(1), ...tenBad])).toEqual({});
    expect(habitsOf([...tenGood, ...tenBad.slice(1)])).toEqual({});
    expect(habitsOf([])).toEqual({});
  });

  it("need a difference of 25 points", () => {
    const eveningHalf = sent({ time: evening, useful: 10, notUseful: 10 });

    expect(
      habitsOf([
        ...sent({ time: morning, useful: 15, notUseful: 5 }),
        ...eveningHalf,
      ])
    ).toEqual({ morning: ["prefer"], evening: ["avoid", "fewer"] });
    expect(
      habitsOf([
        ...sent({ time: morning, useful: 74, notUseful: 26 }),
        ...eveningHalf,
      ])
    ).toEqual({});
  });

  it("give the numbers of the group and of all others", () => {
    const [pattern] = followUpPatternsOf([
      ...sent({ time: morning, useful: 9, notUseful: 3 }),
      ...sent({ time: evening, useful: 2, notUseful: 9 }),
    ]);

    expect(pattern).toEqual({
      group: "morning",
      numbers: {
        usefulPercent: 75,
        clearLabels: 12,
        usefulPercentOfOthers: 18,
        clearLabelsOfOthers: 11,
      },
      supportedHabits: ["prefer"],
    });
  });

  it("support only fewer follow-ups on the worse kind of day", () => {
    const followUps = [
      ...sent({ time: morning, useful: 10, notUseful: 2 }),
      ...sent({ day: saturday, time: morning, useful: 2, notUseful: 10 }),
    ];

    expect(habitsOf(followUps)).toEqual({ weekend: ["fewer"] });
  });

  it("count a message in the time zone of its send after a time zone change", () => {
    const beforeMove = sent({ time: morning, useful: 10, notUseful: 0 });
    const afterMove = sent({
      time: "14:00",
      useful: 10,
      notUseful: 0,
      timeZone: newYork,
    });
    const badEvenings = sent({ time: evening, useful: 0, notUseful: 10 });

    expect(
      followUpPatternsOf([...beforeMove, ...afterMove, ...badEvenings])[0]
    ).toMatchObject({
      group: "morning",
      numbers: { clearLabels: 20, usefulPercent: 100 },
    });
  });

  it.each([
    ["2026-10-24T09:59:00Z", "morning", "weekend"],
    ["2026-10-24T10:00:00Z", "afternoon", "weekend"],
    ["2026-10-26T10:59:00Z", "morning", "weekday"],
    ["2026-10-26T11:00:00Z", "afternoon", "weekday"],
    ["2026-03-29T03:59:00Z", "night", "weekend"],
    ["2026-03-29T04:00:00Z", "morning", "weekend"],
    ["2026-12-04T22:59:00Z", "evening", "weekday"],
    ["2026-12-04T23:00:00Z", "night", "weekend"],
    ["2026-12-06T23:00:00Z", "night", "weekday"],
  ])(
    "put %s into the %s of a %s in Warsaw, also around a daylight saving change",
    (instant, partOfDay, dayKind) => {
      expect(
        localGroupsOf({
          sentAt: DateTime.makeUnsafe(instant),
          timeZone: warsaw,
        })
      ).toEqual({ partOfDay, dayKind });
    }
  );
});
