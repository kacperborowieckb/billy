import { fullTurn } from "@repo/pen-billy/curves";

import { materials } from "../palette";
import { page } from "../story/format";
import type { Pulse } from "../story/pulse";
import { boxLeft, lineAt } from "../story/todos";

type Paint = CanvasRenderingContext2D;

const { width, height, corner, dotGap } = page;
const pagesBelow = 7;
const rings = 30;
const holeLine = 40;
const ringTop = -16;
const firstDot = { x: boxLeft % dotGap, y: lineAt(0) % dotGap };
const firstRow = 2;
const dotSize = 2.3;

const sheet = (grow: number) => {
  const path = new Path2D();
  path.roundRect(-grow, 0, width + grow * 2, height + grow, corner);
  return path;
};

const paintShadow = (context: Paint) => {
  const { a: zoom } = context.getTransform();
  for (const { away, blur, alpha } of [
    { away: 6, blur: 10, alpha: 0.3 },
    { away: 26, blur: 48, alpha: 0.24 },
    { away: 60, blur: 130, alpha: 0.2 },
  ]) {
    context.save();
    context.shadowColor = `rgba(34, 30, 26, ${alpha})`;
    context.shadowBlur = blur * zoom;
    context.shadowOffsetX = away * 0.75 * zoom;
    context.shadowOffsetY = away * zoom;
    context.fillStyle = materials.cover;
    context.fill(sheet(10));
    context.restore();
  }
};

export const paintPad = (context: Paint) => {
  paintShadow(context);
  for (let index = pagesBelow; index > 0; index -= 1) {
    context.fillStyle = index % 2 ? materials.pageEdge : materials.paper;
    context.fill(sheet(index * 1.25));
  }
};

export const paintPaper = (context: Paint) => {
  context.fillStyle = materials.paper;
  context.fill(sheet(0));
};

const columns = Math.floor((width - firstDot.x) / dotGap) + 1;
const rows = Math.floor((height - firstDot.y) / dotGap) + 1;

const rowOfDots = (y: number, riseAt: (x: number) => number = () => 0) => {
  const path = new Path2D();
  for (let column = 0; column < columns; column += 1) {
    const x = firstDot.x + column * dotGap;
    const top = y - riseAt(x);
    path.moveTo(x + dotSize, top);
    path.arc(x, top, dotSize, 0, fullTurn);
  }
  return path;
};

export const paintDots = (context: Paint, pulse?: Pulse) => {
  context.fillStyle = materials.dot;
  for (let row = firstRow; row < rows; row += 1) {
    const y = firstDot.y + row * dotGap;
    context.fill(rowOfDots(y, y === pulse?.line ? pulse.riseAt : undefined));
  }
};

const wire = (
  context: Paint,
  {
    x,
    inset,
    color,
    weight,
  }: Record<"x" | "inset" | "weight", number> & {
    color: string;
  }
) => {
  context.strokeStyle = color;
  context.lineWidth = weight;
  context.beginPath();
  for (const side of [x - 3, x + 4]) {
    context.moveTo(side, holeLine - inset);
    context.lineTo(side, ringTop + inset);
  }
  context.stroke();
};

export const paintRings = (context: Paint) => {
  const gap = width / rings;
  context.save();
  context.lineCap = "round";
  for (let index = 0; index < rings; index += 1) {
    const x = (index + 0.5) * gap;
    context.fillStyle = "#4a4640";
    context.beginPath();
    context.roundRect(x - 8, holeLine - 8, 16, 16, 4);
    context.fill();
    wire(context, { x, inset: 0, color: materials.wire, weight: 6 });
    wire(context, { x: x - 1, inset: 4, color: "#d9dce2", weight: 1.8 });
  }
  context.restore();
};
