import { describe, expect, it } from "vitest";

import { metricOnDay } from "../../src/billy-page/page-query.ts";

const wednesday = "2027-03-24";

const daysOn = (days: Partial<Parameters<typeof metricOnDay>[0]>) => {
  const { aggregate: _same, ...rest } = metricOnDay(
    { aggregate: "done_rate", ...days },
    wednesday
  );
  return rest;
};

describe("the days of a query at an open", () => {
  it.each([
    {
      period: "a relative week that runs",
      days: { from: "{{week}}", to: "{{week + 6 days}}" },
      read: { from: "2027-03-22", to: wednesday },
    },
    {
      period: "a typed period that runs",
      days: { from: "2027-03-22", to: "2027-03-31" },
      read: { from: "2027-03-22", to: wednesday },
    },
    {
      period: "a comparison with the week that runs",
      days: {
        from: "{{week - 1 week}}",
        to: "{{week - 1 day}}",
        compareTo: { from: "{{week}}", to: "{{week + 6 days}}" },
      },
      read: {
        from: "2027-03-15",
        to: "2027-03-21",
        compareTo: { from: "2027-03-22", to: wednesday },
      },
    },
    {
      period: "a period to come",
      days: { from: "{{week + 5 days}}", to: "{{week + 6 days}}" },
      read: { from: "2027-03-27", to: "2027-03-28" },
    },
    { period: "all the time", days: {}, read: {} },
  ])("reads $period", ({ days, read }) => {
    expect(daysOn(days)).toEqual(read);
  });
});
