import { penLine } from "@repo/pen-paper/pen-line";
import { partOf } from "@repo/pen-paper/strokes";
import type { PenStroke } from "@repo/pen-paper/strokes";
import { easeInOut, shareOf } from "@repo/pen-paper/timing";

import { brand } from "../palette";
import { strokeOffset } from "./redrawn";

export interface Writing {
  strokes: readonly PenStroke[];
  color?: string;
  width?: number;
}

type RiseAt = (x: number) => number;

const penWidth = 4.6;

const level: RiseAt = () => 0;

export const paintWriting = (
  context: CanvasRenderingContext2D,
  { strokes, color = brand.pen, width = penWidth }: Writing,
  { time, riseAt = level }: { time: number; riseAt?: RiseAt }
) => {
  for (const [index, stroke] of strokes.entries()) {
    if (time <= stroke.from) {
      continue;
    }
    const share = easeInOut(shareOf(stroke, time));
    const [dx, dy] = strokeOffset(index * 5.3, time);
    context.save();
    context.translate(dx, dy - riseAt(stroke.points[0][0]));
    penLine(context, partOf(stroke.points, share), {
      color,
      width,
      isKept: share >= 1,
    });
    context.restore();
  }
};
