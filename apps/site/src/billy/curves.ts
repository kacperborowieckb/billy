export type Point = readonly [x: number, y: number];
export type Outline = readonly Point[];
type CurveStep = readonly [
  ax: number,
  ay: number,
  bx: number,
  by: number,
  x: number,
  y: number,
];

export const fullTurn = Math.PI * 2;

export const clamp = (value: number, least = 0, most = 1) =>
  Math.max(least, Math.min(most, value));
export const lerp = (from: number, to: number, share: number) =>
  from + (to - from) * share;
export const smooth = (value: number) => {
  const share = clamp(value);
  return share * share * (3 - 2 * share);
};
export const noise = (seed: number) => {
  const wave = Math.sin(seed * 127.1 + 311.7) * 43_758.545;
  return wave - Math.floor(wave);
};
export const round = (value: number) => Math.round(value * 100) / 100;

export const rotated = (
  [x, y]: Point,
  [px, py]: Point,
  turn: number
): Point => {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  return [
    px + (x - px) * cos - (y - py) * sin,
    py + (x - px) * sin + (y - py) * cos,
  ];
};

export const scaled = ([x, y]: Point, [px, py]: Point, size: number): Point => [
  px + (x - px) * size,
  py + (y - py) * size,
];

export const between = (from: Point, to: Point, share: number): Point => [
  lerp(from[0], to[0], share),
  lerp(from[1], to[1], share),
];

export const morphed = (from: Outline, to: Outline, share: number): Outline =>
  share === 0
    ? from
    : from.map((point, index) => between(point, to[index] ?? point, share));

interface Oval {
  rx: number;
  ry?: number;
  turn?: number;
  count?: number;
  from?: number;
}

export const oval = (
  center: Point,
  { rx, ry = rx, turn = 0, count = 10, from = 0 }: Oval
): Outline =>
  Array.from({ length: count }, (_, index) => {
    const angle = from + (index / count) * fullTurn;
    return rotated(
      [center[0] + Math.cos(angle) * rx, center[1] + Math.sin(angle) * ry],
      center,
      turn
    );
  });

export const clockwise = (points: Outline): Outline => {
  let area = 0;
  for (const [index, [x, y]] of points.entries()) {
    const [nextX, nextY] = points[(index + 1) % points.length];
    area += x * nextY - nextX * y;
  }
  return area < 0 ? points.toReversed() : points;
};

export const curvesOf = (points: Outline, closed: boolean): CurveStep[] => {
  const count = points.length;
  const at = (index: number) =>
    closed
      ? points[(index + count) % count]
      : points[clamp(index, 0, count - 1)];
  return Array.from({ length: closed ? count : count - 1 }, (_, index) => {
    const before = at(index - 1);
    const from = at(index);
    const to = at(index + 1);
    const after = at(index + 2);
    return [
      from[0] + (to[0] - before[0]) / 6,
      from[1] + (to[1] - before[1]) / 6,
      to[0] - (after[0] - from[0]) / 6,
      to[1] - (after[1] - from[1]) / 6,
      to[0],
      to[1],
    ];
  });
};

const samplesPerCurve = 6;

const sampled = (points: Outline, closed: boolean): Point[] => {
  const [start] = points;
  const line: Point[] = [start];
  let [fromX, fromY] = start;
  for (const [ax, ay, bx, by, x, y] of curvesOf(points, closed)) {
    for (let index = 1; index <= samplesPerCurve; index += 1) {
      const k = index / samplesPerCurve;
      const j = 1 - k;
      const [first, second, third, fourth] = [
        j ** 3,
        3 * j * j * k,
        3 * j * k * k,
        k ** 3,
      ];
      line.push([
        first * fromX + second * ax + third * bx + fourth * x,
        first * fromY + second * ay + third * by + fourth * y,
      ]);
    }
    [fromX, fromY] = [x, y];
  }
  return closed ? line.slice(0, -1) : line;
};

export interface Nib {
  closed: boolean;
  width: number;
  contrast: number;
}

export const inkedLine = (
  points: Outline,
  { closed, width, contrast }: Nib
): Outline[] => {
  const line = sampled(closed ? clockwise(points) : points, closed);
  const last = line.length - 1;
  const outer: Point[] = [];
  const inner: Point[] = [];
  for (const [index, [x, y]] of line.entries()) {
    const [ax, ay] =
      line[closed ? (index + last) % line.length : Math.max(0, index - 1)];
    const [bx, by] =
      line[closed ? (index + 1) % line.length : Math.min(last, index + 1)];
    const size = Math.hypot(bx - ax, by - ay) || 1;
    const normalX = (by - ay) / size;
    const normalY = -(bx - ax) / size;
    const fromEnd = Math.min(index, last - index) / Math.max(1, last * 0.3);
    const press = closed
      ? 1 + contrast * (normalY * 0.8 - normalX * 0.6)
      : lerp(1 - contrast * 1.2, 1, smooth(fromEnd));
    const half = (width * Math.max(0.2, press)) / 2;
    outer.push([x + normalX * half, y + normalY * half]);
    inner.push([x - normalX * half, y - normalY * half]);
  }
  return closed ? [outer, inner] : [[...outer, ...inner.toReversed()]];
};

export const pathOf = (points: Outline, closed: boolean, sharp = false) => {
  const start = `M${round(points[0][0])} ${round(points[0][1])}`;
  const steps = sharp
    ? points.slice(1).map(([x, y]) => `L${round(x)} ${round(y)}`)
    : curvesOf(points, closed).map((step) => `C${step.map(round).join(" ")}`);
  return `${start}${steps.join("")}${closed ? "Z" : ""}`;
};
