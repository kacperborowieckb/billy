import type { Scene } from "./body";
import type { Outline, Point } from "./curves";
import { rotated } from "./curves";
import type { Ink } from "./ink";
import type { Side } from "./pose";
import type { Place } from "./space";

interface SeatedFoot {
  outline: Outline;
  toes: readonly number[];
  pivot: Point;
  turn: number;
}

const feet: Record<Side, SeatedFoot> = {
  left: {
    outline: [
      [96, 238],
      [95, 229],
      [101, 221],
      [112, 217],
      [125, 217],
      [134, 222],
      [139, 231],
      [136, 240],
      [116, 241],
    ],
    toes: [113, 123],
    pivot: [104, 226],
    turn: -1,
  },
  right: {
    outline: [
      [162, 237],
      [168, 228],
      [179, 219],
      [193, 217],
      [203, 222],
      [208, 231],
      [205, 240],
      [184, 241],
    ],
    toes: [184, 194],
    pivot: [198, 226],
    turn: 1,
  },
};

const dangle = 46;

const toeAt = (x: number): Outline => [
  [x, 224],
  [x + 3, 229],
  [x + 3, 238],
];

export const drawFoot = (
  ink: Ink,
  side: Side,
  { figure: { pose }, space }: Scene
) => {
  const { outline, toes, pivot, turn } = feet[side];
  const hanging = pose.lift + pose.leap * dangle;
  const dangling: Place = (point) => {
    const [x, y] = space.ground(rotated(point, pivot, turn * hanging * 0.008));
    return [x, y + hanging * 0.13];
  };
  ink.shape(`${side}Foot`, outline.map(dangling), { tone: "foot" });
  for (const [index, x] of toes.entries()) {
    ink.line(`${side}Toe${index}`, toeAt(x).map(dangling), { weight: 0.62 });
  }
};
