import type { Scene } from "./body";
import type { Outline, Point } from "./curves";
import { clamp, clockwise, lerp, oval, rotated } from "./curves";
import type { Ink } from "./ink";
import type { Side } from "./pose";
import { widthAlong } from "./space";

export type Along = (share: number, offset?: number) => Point;

interface Arm {
  side: Side;
  wrist: Point;
  at: Along;
  angle: number;
  spread: number;
  grip: number;
  hands: number;
}

interface Paw {
  shapes: Outline[];
  gaps: Outline[];
  pads: Outline[];
  tip: Point;
}

const shoulders: Record<Side, Point> = { left: [115, 157], right: [193, 157] };
const armWidths = [
  [0, 15.5],
  [0.3, 15.5],
  [0.55, 13.4],
  [0.8, 10.8],
  [1, 10],
] as const;
const wristShare = 0.95;
const forearmShare = 0.42;
const signOf: Record<Side, 1 | -1> = { left: -1, right: 1 };
const fingerLengths = [0.84, 1, 0.98, 0.8] as const;
const palmShape: Outline = [
  [-1, -8],
  [4, -10.6],
  [12, -11],
  [18, -7],
  [19, 0],
  [18, 7],
  [12, 11],
  [4, 10.6],
  [-1, 8],
  [-4, 0],
];

export const armOf = (
  side: Side,
  { figure: { pose }, space, look }: Scene
): Arm => {
  const sign = signOf[side];
  const shoulder = space.body(shoulders[side]);
  const wrist = space.body([pose[`${side}X`], pose[`${side}Y`]]);
  const [dx, dy] = [wrist[0] - shoulder[0], wrist[1] - shoulder[1]];
  const reach = Math.hypot(dx, dy) || 1;
  const bone = Math.max(28, reach * 0.53);
  const bulge =
    Math.sqrt(Math.max(0, bone ** 2 - (reach / 2) ** 2)) *
    pose[`${side}Bend`] *
    sign;
  const elbow: Point = [
    shoulder[0] + dx / 2 + (dy / reach) * bulge,
    shoulder[1] + dy / 2 - (dx / reach) * bulge,
  ];
  const bend: Point = [
    elbow[0] * 1.6 - (shoulder[0] + wrist[0]) * 0.3,
    elbow[1] * 1.6 - (shoulder[1] + wrist[1]) * 0.3,
  ];
  const at: Along = (share, offset = 0) => {
    const [a, b, d] = [(1 - share) ** 2, 2 * share * (1 - share), share ** 2];
    const alongX = lerp(bend[0] - shoulder[0], wrist[0] - bend[0], share);
    const alongY = lerp(bend[1] - shoulder[1], wrist[1] - bend[1], share);
    const length = Math.hypot(alongX, alongY) || 1;
    const width = widthAlong(armWidths, share) * look.body.arms * offset;
    return [
      a * shoulder[0] + b * bend[0] + d * wrist[0] - (alongY / length) * width,
      a * shoulder[1] + b * bend[1] + d * wrist[1] + (alongX / length) * width,
    ];
  };
  return {
    side,
    wrist,
    at,
    angle: pose[`${side}Angle`],
    spread: clamp(pose[`${side}Spread`], 0, 1.2),
    grip: clamp(pose[`${side}Grip`]),
    hands: look.body.hands,
  };
};

interface Finger {
  from: Point;
  turn: number;
  length: number;
}

const fingerWidth = 3.9;

const fingerShape = ({ from: [x, y], turn, length }: Finger): Outline => {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const at = (along: number, across: number): Point => [
    x + cos * along - sin * across,
    y + sin * along + cos * across,
  ];
  const joint = length * 0.6;
  const knuckle = length + fingerWidth * 0.57;
  return [
    at(0, fingerWidth),
    at(joint, fingerWidth * 1.06),
    at(knuckle, fingerWidth * 0.72),
    at(length + fingerWidth * 0.95, 0),
    at(knuckle, -fingerWidth * 0.72),
    at(joint, -fingerWidth * 1.06),
    at(0, -fingerWidth),
  ];
};

export const pawOf = ({
  side,
  wrist,
  angle,
  spread,
  grip,
  hands,
}: Arm): Paw => {
  const thumb = signOf[side];
  const place = ([x, y]: Point): Point =>
    rotated([wrist[0] + x * hands, wrist[1] + y * hands], wrist, angle);
  const fan = 0.06 + spread * 0.23;
  const fingers = fingerLengths.map((long, index) => {
    const row = index - 1.5;
    return fingerShape({
      from: [13, row * (4.9 + spread * 0.6)],
      turn: row * fan * (1 - grip * 0.6),
      length: lerp(8, 12.5, spread) * long * (1 - grip * 0.5),
    });
  });
  const thumbShape = fingerShape({
    from: [4, thumb * -7],
    turn: thumb * -lerp(0.45, 1.05, spread),
    length: lerp(6, 10.5, spread) * (1 - grip * 0.3),
  });
  const gaps = [-1, 0, 1].map((row): Outline => [
    [13, row * 5],
    [17 + spread * 3, row * (5 + spread * 1.6)],
    [22 + spread * 1.5 - grip * 5, row * (5.2 + spread * 2.4)],
  ]);
  const fingerPads = fingerLengths.map((_, index) => {
    const row = index - 1.5;
    const turn = row * fan;
    return oval([13 + Math.cos(turn) * 10, row * 5.4 + Math.sin(turn) * 10], {
      rx: 2.7,
      ry: 2.2,
      turn,
      count: 7,
    });
  });
  const pads = [oval([8, 0], { rx: 6, ry: 6.6, count: 8 }), ...fingerPads];
  const placed = (outline: Outline) => outline.map(place);
  return {
    shapes: [palmShape, thumbShape, ...fingers].map(placed).map(clockwise),
    gaps: gaps.map(placed),
    pads: pads.map(placed),
    tip: place([30, 0]),
  };
};

const nineths = Array.from({ length: 9 }, (_, index) => index / 8);

const edgeOf = (at: Along, offset: number, [from, to]: Point): Outline =>
  nineths.map((share) => at(lerp(from, to, share), offset));

export const outerRim = (at: Along, offset: number, span: Point): Outline => {
  const edge = edgeOf(at, offset, span);
  const core = edgeOf(at, 0, span);
  return edge.filter((_, index) => {
    const here = Math.max(1, index);
    const [edgeTo, edgeFrom] = [edge[here], edge[here - 1]];
    const [coreTo, coreFrom] = [core[here], core[here - 1]];
    return (
      (edgeTo[0] - edgeFrom[0]) * (coreTo[0] - coreFrom[0]) +
        (edgeTo[1] - edgeFrom[1]) * (coreTo[1] - coreFrom[1]) >
      0
    );
  });
};

const capOf = (at: Along, arms: number): Outline => {
  const [x, y] = at(0);
  const [edgeX, edgeY] = at(0, 1);
  const turn = Math.atan2(edgeY - y, edgeX - x);
  return [0.25, 0.5, 0.75].map((share): Point => [
    x + Math.cos(turn + share * Math.PI) * 15.5 * arms,
    y + Math.sin(turn + share * Math.PI) * 15.5 * arms,
  ]);
};

const cuffOf = (at: Along) =>
  clockwise([
    at(0.8, -1),
    at(0.85, -0.5),
    at(0.865, 0),
    at(0.85, 0.5),
    at(0.8, 1),
    at(1, 0.98),
    at(1, -0.98),
  ]);

const drawPaw = (
  ink: Ink,
  key: string,
  { paw, cuff, palm }: { paw: Paw; cuff: Outline; palm: number }
) => {
  ink.fills(`${key}Paw`, [...paw.shapes, cuff], { tone: "paw" });
  for (const [index, gap] of paw.gaps.entries()) {
    ink.line(`${key}Gap${index}`, gap, { weight: 0.62 });
  }
  if (palm > 0.1) {
    ink.fills(`${key}Pads`, paw.pads, { tone: "pad", alpha: clamp(palm) });
  }
};

const drawArmFrom = (
  ink: Ink,
  { side, from }: { side: Side; from: number },
  scene: Scene
) => {
  const arm = armOf(side, scene);
  const paw = pawOf(arm);
  const { at } = arm;
  const inner = signOf[side];
  const key = from ? `${side}Front` : side;
  const span: Point = [from, 1];
  const cap = capOf(at, scene.look.body.arms);
  const sleeve = clockwise([
    ...edgeOf(at, -1, span),
    ...edgeOf(at, 1, span).toReversed(),
    ...(from ? [] : cap),
  ]);
  ink.halo(`${key}Paw`, paw.shapes);
  ink.fill(`${key}Arm`, sleeve, { tone: "arm" });
  ink.shade(
    `${key}ArmShade`,
    [
      ...edgeOf(at, -inner, span),
      ...edgeOf(at, -inner * 0.35, span).toReversed(),
    ],
    sleeve
  );
  const crease = outerRim(at, inner, [Math.max(from, 0.24), wristShare]);
  const [start, end] = [crease[0], crease.at(-1)];
  if (
    crease.length > 2 &&
    start &&
    end &&
    Math.hypot(end[0] - start[0], end[1] - start[1]) > 17
  ) {
    ink.line(`${key}Inner`, crease);
  }
  const rim = outerRim(at, -inner, [
    Math.max(from, side === "left" ? 0.36 : 0.02),
    wristShare,
  ]);
  if (rim.length > 2) {
    ink.line(`${key}Outer`, rim);
  }
  drawPaw(ink, key, {
    paw,
    cuff: cuffOf(at),
    palm: side === "right" ? scene.figure.pose.palm : 0,
  });
};

export const drawArm = (ink: Ink, side: Side, scene: Scene) =>
  drawArmFrom(ink, { side, from: 0 }, scene);

export const drawForearm = (ink: Ink, side: Side, scene: Scene) =>
  drawArmFrom(ink, { side, from: forearmShare }, scene);
