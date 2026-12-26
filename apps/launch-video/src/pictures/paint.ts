import type { Outline, Point } from "@repo/pen-billy/curves";
import { fullTurn } from "@repo/pen-billy/curves";
import { subdivided } from "@repo/pen-paper/strokes";

import { billyScale } from "../actors/entrances";
import { taskPlaces } from "../actors/script";
import { outlinePath } from "../ink/sketch";
import { materials } from "../palette";
import { easeOut } from "../story/timing";
import type { TaskName } from "../story/todos";

export type Paint = CanvasRenderingContext2D;

export const flat = (points: Outline) => subdivided(points, 10);

export const rectangle = (
  [left, top]: Point,
  [right, bottom]: Point
): Outline => [
  [left, bottom],
  [left, top],
  [right, top],
  [right, bottom],
  [left, bottom],
];

export const onPaper = (context: Paint, area: Outline, alpha = 1) => {
  context.save();
  context.globalAlpha = alpha;
  context.fillStyle = materials.paper;
  context.fill(outlinePath(area));
  context.restore();
};

export const wash = (
  context: Paint,
  area: Outline,
  { color, share }: { color: string; share: number }
) => {
  if (share <= 0) {
    return;
  }
  const xs = area.map(([x]) => x);
  const ys = area.map(([, y]) => y);
  const middle: Point = [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...ys) + Math.max(...ys)) / 2,
  ];
  const reach = Math.max(
    ...area.map(([x, y]) => Math.hypot(x - middle[0], y - middle[1]))
  );
  const path = outlinePath(area);
  context.save();
  context.clip(path);
  context.fillStyle = color;
  context.globalAlpha = 0.5 * share;
  context.fill(path);
  for (const [size, alpha] of [
    [1.15, 0.36],
    [0.7, 0.3],
  ]) {
    context.globalAlpha = alpha * share;
    context.beginPath();
    context.arc(...middle, reach * size * easeOut(share), 0, fullTurn);
    context.fill();
  }
  context.restore();
};

export const standing = (
  context: Paint,
  {
    at: [x, y],
    size = 1,
    stretch = 1,
    turn = 0,
  }: { at: Point; size?: number; stretch?: number; turn?: number },
  paint: () => void
) => {
  context.save();
  context.translate(x, y);
  context.rotate(turn);
  context.scale(size * (2 - stretch), size * stretch);
  paint();
  context.restore();
};

const drawnForScale = 1.5;
export const pictureScale = billyScale / drawnForScale;

export const besideBilly = (
  context: Paint,
  task: TaskName,
  paint: () => void
) => {
  const { x, line } = taskPlaces[task];
  standing(context, { at: [x, line], size: pictureScale }, paint);
};
