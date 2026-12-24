import { describe, expect, it } from "vitest";

import { csvOf } from "../src/billy-page/page-csv.ts";

const linesOf = (...cells: readonly (number | string)[]) =>
  csvOf([{ name: "", rows: cells.map((cell) => [cell]) }], [], "UTC")
    .split("\r\n")
    .slice(0, cells.length);

describe("the CSV of a page", () => {
  it("holds each table with its name, and the time of each source", () => {
    const text = csvOf(
      [
        {
          name: "Each week",
          rows: [
            ["Week", "Run, km"],
            ["Mon 16 Nov", 18.25],
          ],
        },
        { name: "Shoes", rows: [["Shoe"], ['The "Dune"']] },
      ],
      [
        { label: "Run log", readAt: "2026-12-24 09:05", problem: "" },
        { label: "Calendar", readAt: "", problem: "It did not answer." },
      ],
      "Europe/Warsaw"
    );

    expect(text).toBe(
      [
        "Each week",
        'Week,"Run, km"',
        "Mon 16 Nov,18.25",
        "",
        "Shoes",
        "Shoe",
        '"The ""Dune"""',
        "",
        "Source,As of (Europe/Warsaw),Problem",
        "Run log,2026-12-24 09:05,",
        "Calendar,,It did not answer.",
        "",
      ].join("\r\n")
    );
  });

  it.each([
    ["=1+1", "'=1+1"],
    ["+48 600", "'+48 600"],
    ["-2+3", "'-2+3"],
    ["@SUM(A1)", "'@SUM(A1)"],
    ["  =1+1", "  '=1+1"],
    ["＝1+1", "'＝1+1"],
    ["a;=1+1", '"a;\'=1+1"'],
    ["\t=1+1", '"\t\'=1+1"'],
    ['a;"=1+1;', '"a;""\'=1+1;"'],
    [
      '=HYPERLINK("https://outside.test")',
      '"\'=HYPERLINK(""https://outside.test"")"',
    ],
  ])("makes the formula %j a text", (cell, line) => {
    expect(linesOf(cell)).toEqual([line]);
  });

  it("keeps a number and a usual text as they are", () => {
    expect(linesOf(-5.5, "5 - 3 = 2", "–")).toEqual(["-5.5", "5 - 3 = 2", "–"]);
  });
});
