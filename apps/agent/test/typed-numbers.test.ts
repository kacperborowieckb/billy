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
    [
      "a grouped number",
      "<p>10 000 steps, 1,250 kcal</p>",
      ["10 000", "1,250"],
    ],
    ["a number that touches a value", "<p>{{ran.km}}0</p>", ["0"]],
    ["a fraction", "<p>½ way, &frac34; done</p>", ["½", "¾"]],
    ["a number as a character reference", "<p>&#52;&#x32;</p>", ["42"]],
    [
      "a number in the name of a part",
      '<billy-number of="a" label="Of 30"></billy-number>',
      ["30"],
    ],
    ["a number for a screen reader", '<i aria-label="5 stars"></i>', ["5"]],
    ["a number after a > in an attribute", '<i title="more > 5"></i>', ["5"]],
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
    ["a value with a digit in its name", "<p>{{week1.items.0.km}}</p>"],
    ["a number inside a name", "<p>Vitamin B12, PM2.5, iPhone15, H2O</p>"],
    [
      "a style",
      "<style>p{margin:12px;color:#112233}/* 5 */</style><p style='gap:4px'>km</p>",
    ],
    ["a character reference with digits", "<p>It&#39;s here&nbsp;now</p>"],
    [
      "an attribute that nothing shows",
      "<p data-n='6' id='p1' class='col-2'>km</p>",
    ],
  ])("lets %s pass", async (_, layout) => {
    expect(await numbersOf(layout)).toEqual([]);
  });

  it("finds a number in the label of a source", async () => {
    expect(await numbersOf("<p>km</p>", ["Runs of 2027", "Sleep"])).toEqual([
      "2027",
    ]);
  });
});
