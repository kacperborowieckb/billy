import type { Outline, Point } from "@repo/pen-billy/curves";

export const tracedPath = (points: Outline) => {
  const path = new Path2D();
  path.moveTo(...points[0]);
  for (const point of points.slice(1)) {
    path.lineTo(...point);
  }
  return path;
};

export const ribbon = (line: Outline, widthAt: (index: number) => number) => {
  const last = line.length - 1;
  const left: Point[] = [];
  const right: Point[] = [];
  for (const [index, [x, y]] of line.entries()) {
    const [ax, ay] = line[Math.max(0, index - 1)];
    const [bx, by] = line[Math.min(last, index + 1)];
    const reach = widthAt(index) / 2 / (Math.hypot(bx - ax, by - ay) || 1);
    const across: Point = [(by - ay) * reach, (ax - bx) * reach];
    left.push([x + across[0], y + across[1]]);
    right.push([x - across[0], y - across[1]]);
  }
  return tracedPath([...left, ...right.toReversed()]);
};
