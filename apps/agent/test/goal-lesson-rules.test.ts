import { DateTime } from "effect";
import { describe, expect, it } from "vitest";

import { lessonOf } from "../src/goal-lesson/goal-lesson.ts";
import type { ClearLabel } from "../src/goal-lesson/goal-lesson.ts";
import type { HelpRule } from "../src/goal-lesson/help-rule.ts";

const dayOf = (day: number) =>
  DateTime.add(DateTime.makeUnsafe("2026-12-01T02:00:00.000Z"), { days: day });

const labels = (
  ...given: readonly (readonly [day: number, label: ClearLabel["label"]])[]
) =>
  given.map(([day, label]) => ({
    label,
    labelledAt: DateTime.formatIso(dayOf(day)),
  }));

const rule = (name: HelpRule["rule"], day: number): HelpRule => ({
  kind: "research",
  rule: name,
  at: DateTime.formatIso(dayOf(day)),
});

const threeNotUseful = labels(
  [1, "not_useful"],
  [2, "not_useful"],
  [3, "not_useful"]
);

const tagOf = (
  given: readonly ClearLabel[],
  today: number,
  ownerRule?: HelpRule
) => lessonOf(given, ownerRule, dayOf(today))._tag;

describe("what Billy learns from the labels of one kind of help", () => {
  it("is nothing at first, and a message of its own after one useful result", () => {
    expect(tagOf([], 4)).toBe("New");
    expect(tagOf(labels([1, "not_useful"]), 4)).toBe("New");
    expect(tagOf(labels([1, "useful"]), 4)).toBe("OwnMessage");
    expect(tagOf(labels([1, "useful"], [2, "not_useful"]), 4)).toBe(
      "OwnMessage"
    );
  });

  it("is a stop of 30 days from the third result in a row that was not wanted", () => {
    expect(tagOf(threeNotUseful.slice(0, 2), 4)).toBe("New");
    expect(lessonOf(threeNotUseful, undefined, dayOf(4))).toEqual({
      _tag: "Stopped",
      since: DateTime.formatIso(dayOf(3)),
      until: dayOf(33),
    });
    expect(tagOf(threeNotUseful, 32)).toBe("Stopped");
    expect(tagOf(threeNotUseful, 33)).toBe("New");
  });

  it("starts in the Brief again after the stop, also when a result was useful before it", () => {
    expect(tagOf([...labels([0, "useful"]), ...threeNotUseful], 33)).toBe(
      "New"
    );
  });

  it("begins the row again after a useful result", () => {
    expect(
      tagOf(
        labels(
          [1, "not_useful"],
          [2, "not_useful"],
          [3, "useful"],
          [4, "not_useful"],
          [5, "not_useful"]
        ),
        6
      )
    ).toBe("OwnMessage");
  });

  it("counts no label from the days of the stop, and counts fresh after it", () => {
    const late = labels([4, "useful"], [5, "not_useful"]);
    expect(tagOf([...threeNotUseful, ...late], 33)).toBe("New");
    expect(
      tagOf(
        [...threeNotUseful, ...labels([40, "not_useful"], [41, "not_useful"])],
        42
      )
    ).toBe("New");
    expect(tagOf([...threeNotUseful, ...labels([40, "useful"])], 42)).toBe(
      "OwnMessage"
    );
  });

  it("gives way to the words of the Owner, and does not come back from the same labels", () => {
    const again = rule("start_again", 4);
    expect(tagOf(threeNotUseful, 5, again)).toBe("New");
    expect(tagOf(labels([1, "useful"]), 5, again)).toBe("New");
    expect(
      tagOf([...threeNotUseful, ...labels([6, "not_useful"])], 7, again)
    ).toBe("New");
    expect(tagOf(labels([1, "useful"]), 400, rule("stopped", 2))).toBe(
      "StoppedByOwner"
    );
  });
});
