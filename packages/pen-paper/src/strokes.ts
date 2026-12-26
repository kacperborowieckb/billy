import { clamp, curvesOf, lerp } from "@repo/pen-billy/curves";
import type { Outline, Point } from "@repo/pen-billy/curves";

import type { Span } from "./timing";

const stepsPerCurve = 8;

export interface PenStroke extends Span {
  points: Outline;
}

export const distance = ([ax, ay]: Point, [bx, by]: Point) =>
  Math.hypot(bx - ax, by - ay);

export const lengthOfLine = (points: Outline) => {
  let length = 0;
  for (let index = 1; index < points.length; index += 1) {
    length += distance(points[index - 1], points[index]);
  }
  return length;
};

const onCurve = (
  from: Point,
  [ax, ay, bx, by, x, y]: ReturnType<typeof curvesOf>[number],
  share: number
): Point => {
  const rest = 1 - share;
  const weights = [
    rest ** 3,
    3 * rest * rest * share,
    3 * rest * share * share,
    share ** 3,
  ];
  const mix = (values: readonly number[]) =>
    values.reduce((sum, value, index) => sum + value * weights[index], 0);
  return [mix([from[0], ax, bx, x]), mix([from[1], ay, by, y])];
};

export const curved = (points: Outline, closed = false): Outline => {
  const [start] = points;
  const line: Point[] = [start];
  let from = start;
  for (const curve of curvesOf(points, closed)) {
    for (let step = 1; step <= stepsPerCurve; step += 1) {
      line.push(onCurve(from, curve, step / stepsPerCurve));
    }
    from = [curve[4], curve[5]];
  }
  return line;
};

export const subdivided = (points: Outline, gap = 6): Outline =>
  points.flatMap((point, index) => {
    const before = points[index - 1];
    if (!before) {
      return [point];
    }
    const steps = Math.max(1, Math.ceil(distance(before, point) / gap));
    return Array.from({ length: steps }, (_, step): Point => {
      const at = (step + 1) / steps;
      return [lerp(before[0], point[0], at), lerp(before[1], point[1], at)];
    });
  });

export const partOf = (points: Outline, share: number): Outline => {
  if (share >= 1) {
    return points;
  }
  let left = lengthOfLine(points) * clamp(share);
  const part: Point[] = [points[0]];
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    const size = distance(from, to);
    if (size >= left) {
      const at = size === 0 ? 0 : left / size;
      part.push([lerp(from[0], to[0], at), lerp(from[1], to[1], at)]);
      return part;
    }
    left -= size;
    part.push(to);
  }
  return part;
};

const strokeSeconds = 0.42;

export interface Wave extends Span {
  each?: number;
}

export const inWave = (
  lines: readonly Outline[],
  { from, to, each = strokeSeconds }: Wave
): PenStroke[] => {
  const starts = lines.map(([[x]]) => x);
  const left = Math.min(...starts);
  const width = Math.max(1, Math.max(...starts) - left);
  const seconds = Math.min(each, to - from);
  return lines.map((points, index) => {
    const across = (starts[index] - left) / width;
    const begins = lerp(from, to - seconds, across);
    return { points, from: begins, to: begins + seconds };
  });
};

export const inTurn = (
  lines: readonly Outline[],
  { from, to }: Span
): PenStroke[] => {
  const lengths = lines.map(lengthOfLine);
  const secondsPerUnit =
    (to - from) / lengths.reduce((sum, length) => sum + length, 0);
  let begins = from;
  return lines.map((points, index) => {
    const stroke = {
      points,
      from: begins,
      to: begins + lengths[index] * secondsPerUnit,
    };
    begins = stroke.to;
    return stroke;
  });
};
