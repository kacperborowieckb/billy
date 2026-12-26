import type { Outline } from "@repo/pen-billy/curves";

import { ribbon, tracedPath } from "./ribbon";
import { distance } from "./strokes";
import { waver } from "./waver";

interface Trace {
  core: Path2D;
  swell: Path2D;
}

const lightest = 0.62;
const pressureSwing = 0.34;
const pressureLength = 26;

const traceOf = (points: Outline, width: number): Trace => {
  const [[x, y]] = points;
  const seed = x * 0.37 + y * 0.11;
  let along = 0;
  const widths = points.map((point, index) => {
    along += index === 0 ? 0 : distance(points[index - 1], point);
    return width * (1 + waver(seed, along / pressureLength) * pressureSwing);
  });
  return {
    core: tracedPath(points),
    swell: ribbon(points, (index) => widths[index]),
  };
};

const traces = new WeakMap<Outline, Trace>();

const keptTrace = (points: Outline, width: number) => {
  const kept = traces.get(points) ?? traceOf(points, width);
  traces.set(points, kept);
  return kept;
};

export const penLine = (
  context: CanvasRenderingContext2D,
  points: Outline,
  { color, width, isKept }: { color: string; width: number; isKept: boolean }
) => {
  const { core, swell } = (isKept ? keptTrace : traceOf)(points, width);
  context.lineCap = "round";
  context.lineJoin = "round";
  context.lineWidth = width * lightest;
  context.strokeStyle = color;
  context.fillStyle = color;
  context.stroke(core);
  context.fill(swell);
};
