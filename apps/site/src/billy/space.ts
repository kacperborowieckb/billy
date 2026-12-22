import type { Point } from "./curves";
import { clamp, lerp, rotated, scaled } from "./curves";
import type { Look } from "./looks";
import type { Figure } from "./rig";

export type Place = (point: Point) => Point;

export interface Space {
  ground: Place;
  body: Place;
  head: Place;
  face: (depth?: number) => Place;
  headShape: Place;
}

export const tailBase: Point = [90, 228];
const headPivot: Point = [152, 134];
const walkingNeck: Point = [56, 47];
const ground = 238;
const middle = 150;

const bump = (value: number, center: number, width: number) =>
  Math.exp(-(((value - center) / width) ** 2));

export const spaceOf = ({ pose, stride, time }: Figure, look: Look): Space => {
  const { body: build } = look;
  const breath = Math.sin(time * (pose.dream > 0.5 ? 1.5 : 2.1));
  const squashed: Place = ([x, y]) => [
    middle + (x - middle) * (1 + pose.squash * 0.6),
    ground - (ground - y) * (1 - pose.squash) - pose.lift,
  ];
  const body: Place = ([x, y]) => {
    const up = Math.max(0, ground - y);
    const wide = (build.width - 1) * bump(y, 200, 52);
    const chest = bump(y, 178, 34) * breath * 0.014;
    return squashed([
      x + (x - middle) * (chest + wide) + pose.lean * (up / 100) ** 1.5,
      ground - (ground - y) * build.height - breath * 0.7 * clamp(up / 80),
    ]);
  };
  const headShape: Place = ([x, y]) => {
    const domed = x + (x - 152) * build.dome * 0.13 * bump(y, 56, 25);
    const plump = domed + (domed - 155) * build.cheeks * 0.1 * bump(y, 110, 24);
    return scaled([plump, y], headPivot, build.head);
  };
  const neck = body([
    headPivot[0] + walkingNeck[0] * stride.crawl,
    headPivot[1] + walkingNeck[1] * stride.crawl,
  ]);
  const head: Place = (point) => {
    const [x, y] = rotated(headShape(point), headPivot, pose.headTurn);
    return [
      x + neck[0] - headPivot[0] + pose.headX,
      y + neck[1] - headPivot[1] + pose.headY,
    ];
  };
  const face =
    (depth = 1): Place =>
    ([x, y]) =>
      head([x + pose.faceX * 3.4 * depth, y + pose.faceY * 2.8 * depth]);
  return { ground: squashed, body, head, face, headShape };
};

export const widthAlong = (
  widths: readonly (readonly [at: number, width: number])[],
  share: number
) => {
  const next = Math.max(
    1,
    widths.findIndex(([at]) => at >= share)
  );
  const [from, fromWidth] = widths[next - 1];
  const [to, toWidth] = widths[next];
  return lerp(fromWidth, toWidth, (share - from) / (to - from));
};
