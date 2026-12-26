import type { Scene } from "./body";
import type { Outline, Point } from "./curves";
import { oval, rotated } from "./curves";
import type { Ink } from "./ink";
import type { Look } from "./look";
import type { Figure } from "./rig";
import type { Place } from "./space";
import { spaceOf } from "./space";

const isShown = 0.03;
const pencilTip: Point = [62, 0];

const inPaw = (
  { figure: { pose }, space }: Scene,
  { turn, size }: { turn: number; size: number }
): Place => {
  const wrist = space.body([pose.rightX, pose.rightY]);
  const [gripX, gripY] = rotated(
    [wrist[0] + 14, wrist[1]],
    wrist,
    pose.rightAngle
  );
  return ([x, y]) =>
    rotated([gripX + x * size, gripY + y * size], [gripX, gripY], turn);
};

const lensAt: Point = [143, 82];
const lensSize = 27;
const pupilSize = 13.5;

export const drawMagnifier = (ink: Ink, { figure, space }: Scene) => {
  const { pose, blink } = figure;
  if (pose.magnifier < isShown) {
    return;
  }
  const size = lensSize * pose.magnifier;
  const [x, y] = space.face()(lensAt);
  const [pawX, pawY] = space.body([pose.leftX, pose.leftY]);
  const angle = Math.atan2(pawY - y, pawX - x);
  const along = (away: number, aside: number): Point =>
    rotated([x + away, y + aside], [x, y], angle);
  const reach = Math.hypot(pawX - x, pawY - y);
  ink.shape(
    "lensHandle",
    [
      along(size, -3.6),
      along(reach + 16, -5),
      along(reach + 16, 5),
      along(size, 3.6),
    ],
    { tone: "canopy", sharp: true, weight: 0.9 }
  );
  const glass = oval([x, y], { rx: size, count: 14 });
  ink.shape("lens", glass, { tone: "bubble", weight: 1.7 });
  if (blink > 0.4) {
    ink.line(
      "lensLid",
      [
        [x - size * 0.6, y],
        [x, y + size * 0.2],
        [x + size * 0.6, y],
      ],
      { weight: 1.1, isFace: true }
    );
    return;
  }
  const pupil: Point = [
    x + pose.gazeX * size * 0.2,
    y + pose.gazeY * size * 0.2,
  ];
  const spot = (aside: number, up: number, spotSize: number) =>
    oval([pupil[0] + aside * size, pupil[1] - up * size], {
      rx: spotSize * pose.magnifier,
      ry: spotSize * 1.16 * pose.magnifier,
    });
  ink.fill("lensPupil", spot(0, 0, pupilSize), { tone: "eye", clip: glass });
  ink.fill("lensShine", spot(0.16, 0.2, 4.6), { tone: "white", clip: glass });
  ink.fill("lensGlint", spot(-0.2, -0.18, 2), { tone: "white", clip: glass });
};

const eyepiece: Point = [198, 74];
const telescopeTurn = 0.44;
const tubes = [
  { length: 26, half: 7, tone: "bubble" },
  { length: 30, half: 10.5, tone: "steel" },
  { length: 36, half: 14.5, tone: "canopy" },
] as const;
const tubeOverlap = 4;
const rimLength = 7;
const rimFlare = 2.5;

export const drawTelescope = (ink: Ink, { figure, space }: Scene) => {
  const { telescope } = figure.pose;
  if (telescope < isShown) {
    return;
  }
  const face = space.face();
  const place = ([x, y]: Point) =>
    face(rotated([eyepiece[0] + x, eyepiece[1] + y], eyepiece, telescopeTurn));
  const between = (left: number, right: number, half: number): Outline =>
    [
      [left, -half],
      [right, -half],
      [right, half],
      [left, half],
    ].map(([x, y]) => place([x, y]));
  let left = 0;
  let right = 0;
  for (const [index, { length, half, tone }] of tubes.entries()) {
    right = left + length * telescope;
    ink.shape(`telescopeTube${index}`, between(left, right, half), {
      tone,
      sharp: true,
      weight: 0.95,
    });
    left = right - tubeOverlap * telescope;
  }
  ink.shape(
    "telescopeRim",
    between(right, right + rimLength * telescope, tubes[2].half + rimFlare),
    { tone: "bubble", sharp: true, weight: 0.95 }
  );
};

const pencilPlace = (scene: Scene) =>
  inPaw(scene, {
    turn: scene.figure.pose.tilt,
    size: scene.figure.pose.pencil,
  });

export const pencilTipOf = (figure: Figure, look: Look): Point =>
  pencilPlace({ figure, look, space: spaceOf(figure, look) })(pencilTip);

export const drawPencil = (ink: Ink, scene: Scene) => {
  if (scene.figure.pose.pencil < isShown) {
    return;
  }
  const place = pencilPlace(scene);
  const placed = (points: Outline) => points.map(place);
  ink.shape("pencilWood", placed([[38, -9], pencilTip, [38, 9]]), {
    tone: "bubble",
    sharp: true,
    weight: 0.85,
  });
  ink.shape("pencilNib", placed([[53, -3.6], pencilTip, [53, 3.6]]), {
    tone: "canopy",
    sharp: true,
    weight: 0.8,
  });
  ink.shape(
    "pencilBody",
    placed([
      [-52, -9],
      [38, -9],
      [38, 9],
      [-52, 9],
    ]),
    { tone: "canopy", sharp: true, weight: 0.95 }
  );
  ink.line(
    "pencilEdge",
    placed([
      [-52, -2],
      [38, -2],
    ]),
    { weight: 0.6 }
  );
};

const earpiece: Point = [2, -36];
const mouthpiece: Point = [2, 44];

const receiverPlace = (scene: Scene) =>
  inPaw(scene, { turn: 0.32, size: scene.figure.pose.receiver });

export const cordEndOf = (figure: Figure, look: Look): Point =>
  receiverPlace({ figure, look, space: spaceOf(figure, look) })(mouthpiece);

export const drawReceiver = (ink: Ink, scene: Scene) => {
  if (scene.figure.pose.receiver < isShown) {
    return;
  }
  const place = receiverPlace(scene);
  const cup = ([x, y]: Point): Outline =>
    [
      [x - 21, y - 13],
      [x + 9, y - 13],
      [x + 9, y + 13],
      [x - 21, y + 13],
    ].map(([cupX, cupY]) => place([cupX, cupY]));
  ink.shape(
    "receiverHandle",
    [
      [0, -44],
      [15, -34],
      [21, 4],
      [15, 42],
      [0, 52],
      [2, 30],
      [8, 4],
      [2, -22],
    ].map(([x, y]) => place([x, y])),
    { tone: "steel", weight: 0.95 }
  );
  ink.shape("receiverEar", cup(earpiece), {
    tone: "canopy",
    sharp: true,
    weight: 0.95,
  });
  ink.shape("receiverMouth", cup(mouthpiece), {
    tone: "canopy",
    sharp: true,
    weight: 0.95,
  });
};
