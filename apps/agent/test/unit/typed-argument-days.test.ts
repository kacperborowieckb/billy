import { describe, expect, it } from "vitest";

import { typedDaysOfArguments } from "../../src/billy-page/typed-argument-days.ts";

describe("the typed days in the arguments of a service read", () => {
  it("finds a day in each form that a service takes, also inside a query and a list", () => {
    expect(
      typedDaysOfArguments({
        startTime: "2027-03-22T00:00:00+01:00",
        endTime: "20270329T000000Z",
        query: "after:2027/03/22 before:1806271200",
        filter: { days: ["2027-03-24"], since: 1_805_670_000 },
      })
    ).toEqual([
      "2027-03-22",
      "20270329",
      "2027/03/22",
      "1806271200",
      "2027-03-24",
      "1805670000",
    ]);
  });

  it("permits relative dates, ids, and other numbers", () => {
    expect(
      typedDaysOfArguments({
        startTime: "{{week | instant}}",
        query: "after:{{today - 7 days | epoch}}",
        pageId: "0c5b8a3e-1111-4222-8333-444455556666",
        project: "2203306141",
        phone: "+48 555-123-456",
        limit: 100,
        archived: false,
      })
    ).toEqual([]);
  });
});
