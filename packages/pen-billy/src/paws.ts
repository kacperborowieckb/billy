import { outerRim } from "./arms";
import type { Along } from "./arms";
import type { Scene } from "./body";
import type { Outline, Point } from "./curves";
import { clamp, clockwise, lerp, rotated } from "./curves";
import type { Leg } from "./gait";
import type { Ink } from "./ink";
import { widthAlong } from "./space";
import type { Stance } from "./stance";

type Widths = readonly (readonly [at: number, width: number])[];

interface LegParts {
  joint: "hips" | "chest";
  root: Point;
  ankle: number;
  bone: number;
  knee: 1 | -1;
  widths: Widths;
  foot: Outline;
  toes: readonly number[];
  tone: string;
  backFrom: number;
  frontFrom: number;
}

const ankleHeight = 227;
const hindFoot: Outline = [
  [-14, 12],
  [-16, 2],
  [-10, -9],
  [3, -12],
  [18, -8],
  [31, -2],
  [38, 6.5],
  [34, 12],
  [9, 13],
];
const frontFoot: Outline = [
  [-10, 11],
  [-12, 1],
  [-6.5, -9],
  [3, -11],
  [14, -8],
  [22, -1],
  [24, 6.5],
  [19.5, 11],
  [5.5, 12],
];
const hind = {
  joint: "hips",
  ankle: -4,
  bone: 20,
  knee: 1,
  foot: hindFoot,
  toes: [16, 25],
} as const;
const front = {
  joint: "chest",
  ankle: 4,
  bone: 19.6,
  knee: -1,
  foot: frontFoot,
  toes: [9, 15],
} as const;

const legs: Record<Leg, LegParts> = {
  nearHind: {
    ...hind,
    root: [2, 15.5],
    widths: [
      [0, 27],
      [0.33, 24],
      [0.67, 15],
      [1, 12],
    ],
    tone: "arm",
    backFrom: 0.52,
    frontFrom: 0.3,
  },
  farHind: {
    ...hind,
    root: [26, 15.5],
    widths: [
      [0, 19.5],
      [0.33, 17.5],
      [0.67, 13],
      [1, 11],
    ],
    tone: "body",
    backFrom: 0.2,
    frontFrom: 0.2,
  },
  nearFront: {
    ...front,
    root: [-13, 8.5],
    widths: [
      [0, 17.5],
      [0.33, 16],
      [0.67, 13],
      [1, 11.5],
    ],
    tone: "arm",
    backFrom: 0.34,
    frontFrom: 0.34,
  },
  farFront: {
    ...front,
    root: [29, 6],
    widths: [
      [0, 15],
      [0.33, 14],
      [0.67, 12.5],
      [1, 11],
    ],
    tone: "body",
    backFrom: 0.2,
    frontFrom: 0.2,
  },
};

const shares = Array.from({ length: 8 }, (_, index) => index / 7);

const limbOf = (
  { bone, knee, widths }: LegParts,
  root: Point,
  ankle: Point
): Along => {
  const [dx, dy] = [ankle[0] - root[0], ankle[1] - root[1]];
  const length = Math.hypot(dx, dy) || 1;
  const half = Math.min(length / 2, bone * 0.995);
  const bulge = Math.sqrt(bone ** 2 - half ** 2) * knee * 1.5;
  const bend: Point = [
    root[0] + dx / 2 + (dy / length) * bulge,
    root[1] + dy / 2 - (dx / length) * bulge,
  ];
  return (share, offset = 0) => {
    const [a, b, d] = [(1 - share) ** 2, 2 * share * (1 - share), share ** 2];
    const alongX = lerp(bend[0] - root[0], ankle[0] - bend[0], share);
    const alongY = lerp(bend[1] - root[1], ankle[1] - bend[1], share);
    const size = Math.hypot(alongX, alongY) || 1;
    const width = widthAlong(widths, share) * offset;
    return [
      a * root[0] + b * bend[0] + d * ankle[0] - (alongY / size) * width,
      a * root[1] + b * bend[1] + d * ankle[1] + (alongX / size) * width,
    ];
  };
};

const capOf = (at: Along, [x, y]: Point): Outline => {
  const [edgeX, edgeY] = at(0, 1);
  return [0.25, 0.5, 0.75].map((share) =>
    rotated([edgeX, edgeY], [x, y], share * Math.PI)
  );
};

const toeAt = (x: number): Outline => [
  [x, -2],
  [x + 2.7, 3.3],
  [x + 2.2, 10],
];

export const drawWalkingLeg = (
  ink: Ink,
  leg: Leg,
  { scene, stance }: { scene: Scene; stance: Stance }
) => {
  const parts = legs[leg];
  const { steps, air } = scene.figure.stride;
  const step = steps[leg];
  const joint = stance[parts.joint];
  const root: Point = [joint[0] + parts.root[0], joint[1] + parts.root[1]];
  const flight = air * 0.55 * clamp(step.lift / 8);
  const ankle: Point = [
    root[0] + parts.ankle + step.x,
    ankleHeight - step.lift - flight,
  ];
  const at = limbOf(parts, root, ankle);
  const back = shares.map((share) => at(share, 1));
  const sleeve = clockwise([
    ...back.toReversed(),
    ...capOf(at, root),
    ...shares.map((share) => at(share, -1)),
  ]);
  ink.fill(leg, sleeve, { tone: parts.tone });
  ink.shade(
    `${leg}Shade`,
    [...back, ...shares.map((share) => at(share, 0.3)).toReversed()],
    sleeve
  );
  for (const [name, edge, from] of [
    ["Back", 1, parts.backFrom],
    ["Front", -1, parts.frontFrom],
  ] as const) {
    const rim = outerRim(at, edge, [from, 1]);
    if (rim.length > 2) {
      ink.line(`${leg}${name}`, rim, { weight: 0.95 });
    }
  }
  const place = ([x, y]: Point): Point =>
    rotated([ankle[0] + x, ankle[1] + y], ankle, step.angle);
  ink.shape(`${leg}Foot`, parts.foot.map(place), { tone: "foot" });
  for (const [index, x] of parts.toes.entries()) {
    ink.line(`${leg}Toe${index}`, toeAt(x).map(place), { weight: 0.6 });
  }
};
