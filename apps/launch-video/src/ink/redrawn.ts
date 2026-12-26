import { noise } from "@repo/pen-billy/curves";
import type { Outline, Point } from "@repo/pen-billy/curves";

import { redrawAt } from "../story/drawings";

const reach = 1.6;
const strokeReach = 0.7;

const offsetOf = (seed: number, time: number, size: number): Point => {
  const redraw = redrawAt(time);
  return [
    (noise(seed + redraw * 13.1) - 0.5) * size,
    (noise(seed * 1.7 + redraw * 7.3) - 0.5) * size,
  ];
};

export const redrawn = (
  points: Outline,
  { seed, time }: { seed: number; time: number }
): Outline =>
  points.map(([x, y], index) => {
    const [dx, dy] = offsetOf(seed + index * 2.3, time, reach);
    return [x + dx, y + dy];
  });

export const strokeOffset = (seed: number, time: number) =>
  offsetOf(seed, time, strokeReach);
