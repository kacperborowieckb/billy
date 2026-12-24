import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { typedNumbersOf } from "../src/billy-page/typed-numbers.ts";

const numbersOf = (layout: string, labels: readonly string[] = []) =>
  Effect.runPromise(
    typedNumbersOf(
      layout,
      labels.map((label) => ({ label }))
    )
  );

describe("the numbers that a layout holds and no source gave", () => {
  it.each([
    ["a plain number", "<p>You ran 42 km.</p>", ["42"]],
    ["a number with a unit", "<b>7.5kg</b>", ["7.5"]],
    [
      "a grouped number",
      "<p>10 000 steps, 1,250 kcal</p>",
      ["10 000", "1,250"],
    ],
    ["a percentage", "<p>80% done</p>", ["80"]],
    ["a date", "<p>Race on 2027-04-18</p>", ["2027", "04", "18"]],
    ["a date in words", "<p>18 April 2027</p>", ["18", "2027"]],
    ["a time", "<p>Starts at 9:30</p>", ["9:30"]],
    ["a number beside a value", "<p>{{ran.km}} of 100</p>", ["100"]],
    ["a number that touches a value", "<p>{{ran.km}}0</p>", ["0"]],
    ["a fraction", "<p>½ way, &frac34; done</p>", ["½", "¾"]],
    ["a number as a character reference", "<p>&#52;&#x32;</p>", ["42"]],
    [
      "a number in the name of a part",
      '<billy-number of="a" label="Of 30"></billy-number>',
      ["30"],
    ],
    [
      "a unit with a number",
      "<billy-number of='a' unit='of 8'></billy-number>",
      ["8"],
    ],
    ["a number for a screen reader", '<i aria-label="5 stars"></i>', ["5"]],
    ["a number after a > in an attribute", '<i title="more > 5"></i>', ["5"]],
    ["a number in a drawing", "<svg><text x='10'>99</text></svg>", ["99"]],
    [
      "a number that a style writes",
      "<style>p::before{content:'12 '}</style><p>km</p>",
      ["12"],
    ],
    [
      "an escaped number that a style writes",
      String.raw`<style>p::before{content:"\34 2"}</style>`,
      ["42"],
    ],
    [
      "an attribute that a style writes",
      "<style>i::after{content: attr(data-n)}</style><i data-n='6'></i>",
      ["6"],
    ],
  ])("finds %s", async (_, layout, numbers) => {
    expect(await numbersOf(layout)).toEqual(numbers);
  });

  it.each([
    ["a value", "<p>{{ran.km | number}} km</p>"],
    ["a value with a digit in its name", "<p>{{week1.items.0.km}}</p>"],
    ["a number inside a name", "<p>Vitamin B12, PM2.5, iPhone15, H2O</p>"],
    ["a squared unit", "<p>{{flat.area}} m², m&sup2;</p>"],
    ["a heading element", "<h2>This week</h2>"],
    [
      "the geometry of a drawing",
      '<svg viewBox="0 0 24 24"><path d="M4 6h16"/></svg>',
    ],
    [
      "a style",
      "<style>p{margin:12px;color:#112233}/* 5 */</style><p style='gap:4px'>km</p>",
    ],
    [
      "a sign that a style writes",
      String.raw`<style>li::before{content:"\2022"}</style>`,
    ],
    ["a character reference with digits", "<p>It&#39;s here&nbsp;now</p>"],
    [
      "an attribute that nothing shows",
      "<p data-n='6' id='p1' class='col-2'>km</p>",
    ],
    ["a comment", "<!-- 42 --><p>km</p>"],
  ])("lets %s pass", async (_, layout) => {
    expect(await numbersOf(layout)).toEqual([]);
  });

  it("finds a number in the label of a source", async () => {
    expect(await numbersOf("<p>km</p>", ["Runs of 2027", "Sleep"])).toEqual([
      "2027",
    ]);
  });
});
