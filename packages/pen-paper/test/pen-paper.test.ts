import assert from "node:assert/strict";
import { test } from "node:test";

import type { Outline } from "@repo/pen-billy/curves";

import { canWrite, handwriting } from "../src/handwriting";
import { curved, inTurn, inWave, lengthOfLine, partOf } from "../src/strokes";
import { easeInOut, shareOf } from "../src/timing";

const rounded = (value: number) => Math.round(value * 1000) / 1000;

test("the hand knows its letters", () => {
  assert.ok(canWrite("Renew passport 8:20"));
  assert.ok(!canWrite("ż"));
  assert.throws(() => handwriting("ż", { x: 0, y: 0, size: 72 }));
});

test("the same words at the same place get the same strokes", () => {
  const place = { x: 40, y: 90, size: 30 };
  assert.deepEqual(
    handwriting("Lake weekend", place),
    handwriting("Lake weekend", place)
  );
});

test("the words stay near their line and inside their width", () => {
  const { lines, width } = handwriting("Plan my day", {
    x: 0,
    y: 0,
    size: 100,
  });
  for (const [x, y] of lines.flat()) {
    assert.ok(x > -10 && x < width + 10, `x ${x}`);
    assert.ok(y > -110 && y < 45, `y ${y}`);
  }
});

test("a wave starts its strokes in the order of their places", () => {
  const lines = [0, 50, 100].map((x) => [
    [x, 0],
    [x + 10, 0],
  ]) as [number, number][][];
  assert.deepEqual(
    inWave(lines, { from: 1, to: 3, each: 1 }).map(({ from }) => from),
    [1, 1.5, 2]
  );
});

test("strokes in turn follow each other without a pause", () => {
  const lines: Outline[] = [
    [
      [0, 0],
      [30, 0],
    ],
    [
      [0, 0],
      [10, 0],
    ],
  ];
  assert.deepEqual(
    inTurn(lines, { from: 0, to: 4 }).map(({ from, to }) => [from, to]),
    [
      [0, 3],
      [3, 4],
    ]
  );
});

test("a part of a stroke has its share of the length", () => {
  const line = curved([
    [0, 0],
    [40, 20],
    [90, -10],
  ]);
  const whole = lengthOfLine(line);
  for (const share of [0.25, 0.5, 0.9]) {
    assert.equal(
      rounded(lengthOfLine(partOf(line, share)) / whole),
      rounded(share)
    );
  }
});

test("a movement starts and ends at rest in its span", () => {
  const span = { from: 2, to: 4 };
  assert.deepEqual(
    [1, 3, 5].map((time) => easeInOut(shareOf(span, time))),
    [0, 0.5, 1]
  );
});
