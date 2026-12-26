import { lerp, smooth } from "@repo/pen-billy/curves";
import type { Outline } from "@repo/pen-billy/curves";
import { ribbon, tracedPath } from "@repo/pen-paper/ribbon";
import { curved, partOf, subdivided } from "@repo/pen-paper/strokes";

import { redrawn } from "./redrawn";

const sketchWidth = 4.2;

export interface SketchLine {
  points: Outline;
  closed?: boolean;
  straight?: boolean;
  weight?: number;
}

export interface Nib {
  color: string;
  width?: number;
  alpha?: number;
}

const taperedWidth = (width: number, last: number, isWhole: boolean) => {
  const taper = Math.max(1, last * 0.25);
  return (index: number) => {
    const fromStart = smooth(index / taper);
    const fromEnd = isWhole ? smooth((last - index) / taper) : 1;
    return width * lerp(0.62, 1.05, Math.min(fromStart, fromEnd));
  };
};

export const sketch = (
  context: CanvasRenderingContext2D,
  {
    lines,
    share,
    time,
  }: { lines: readonly SketchLine[]; share: number; time: number },
  { color, width = sketchWidth, alpha = 1 }: Nib
) => {
  const overlap = 1.6;
  const reach = lines.length + overlap;
  context.save();
  context.fillStyle = color;
  for (const [index, line] of lines.entries()) {
    const part = smooth((share * reach - index) / (1 + overlap));
    if (part <= 0) {
      continue;
    }
    const { points, closed = false, straight = false, weight = 1 } = line;
    const moved = redrawn(points, { seed: index * 3.7, time });
    const whole = straight ? subdivided(moved) : curved(moved, closed);
    context.globalAlpha = alpha * Math.min(1, part * 4);
    const drawn = partOf(whole, part);
    const widthAt = taperedWidth(width * weight, drawn.length - 1, part >= 1);
    context.fill(ribbon(drawn, widthAt));
  }
  context.restore();
};

export const outlinePath = (points: Outline, closed = true) =>
  tracedPath(curved(points, closed));

export const tracedLine = (
  context: CanvasRenderingContext2D,
  points: Outline,
  { color, width = sketchWidth, alpha = 1 }: Nib
) => {
  context.save();
  context.strokeStyle = color;
  context.lineWidth = width;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.globalAlpha = alpha;
  context.stroke(tracedPath(points));
  context.restore();
};
