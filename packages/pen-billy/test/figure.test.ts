import assert from "node:assert/strict";
import { test } from "node:test";

import { acts } from "../src/acts";
import type { Mood } from "../src/acts";
import type { Outline } from "../src/curves";
import { drawBilly } from "../src/figure";
import type { Ink } from "../src/ink";
import { billyLook } from "../src/look";
import { Rig } from "../src/rig";
import { view } from "../src/view";

const recorded = (rig: Rig) => {
  const outlines: Outline[] = [];
  const keep = (_key: string, points: Outline) => {
    outlines.push(points);
  };
  const keepAll = (_key: string, shapes: readonly Outline[]) => {
    outlines.push(...shapes);
  };
  const ink: Ink = {
    fill: keep,
    line: keep,
    shape: keep,
    shade: keep,
    halo: keepAll,
    fills: keepAll,
  };
  drawBilly(ink, rig.figure, billyLook);
  return outlines;
};

const isInView = ([x, y]: Outline[number]) =>
  x >= view.left &&
  y >= view.top &&
  x <= view.left + view.size &&
  y <= view.top + view.size;

for (const mood of Object.keys(acts) as Mood[]) {
  test(`Billy stays on his canvas through the act "${mood}"`, () => {
    const rig = new Rig(billyLook, mood);
    rig.restart(mood);
    for (let frame = 0; frame < 180; frame += 1) {
      rig.advance(1 / 60);
      const outlines = recorded(rig).filter((outline) => outline.length > 0);
      assert.ok(outlines.length > 20);
      assert.ok(outlines.every((outline) => outline.some(isInView)));
      assert.ok(outlines.flat().flat().every(Number.isFinite));
    }
  });
}

test("Billy gets on his four feet while he walks, and sits down after it", () => {
  const rig = new Rig(billyLook, "idle");
  for (let frame = 0; frame < 60; frame += 1) {
    rig.walk(0.02);
    rig.advance(1 / 60);
  }
  assert.ok(rig.figure.stride.crawl > 0.9);
  for (let frame = 0; frame < 90; frame += 1) {
    rig.advance(1 / 60);
  }
  assert.equal(rig.figure.stride.crawl, 0);
});

test("Billy sits down at once when he settles", () => {
  const rig = new Rig(billyLook, "idle");
  for (let frame = 0; frame < 60; frame += 1) {
    rig.walk(0.05);
    rig.advance(1 / 60);
  }
  rig.settle();
  for (let frame = 0; frame < 5; frame += 1) {
    rig.advance(1 / 60);
  }
  assert.ok(rig.figure.stride.crawl < 0.5);
});
