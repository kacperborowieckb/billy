export const rest = {
  headX: 0,
  headY: 0,
  headTurn: 0,
  faceX: 0,
  faceY: 0,
  ears: 0,
  browLeft: 0,
  browRight: 0,
  lid: 0,
  happy: 0,
  gazeX: 0,
  gazeY: 0,
  open: 0,
  smile: 0,
  tail: 0,
  tailCurl: 0,
  lean: 0,
  squash: 0,
  lift: 0,
  leftX: 137,
  leftY: 189,
  leftAngle: 1.05,
  leftSpread: 0.05,
  leftBend: 1,
  leftGrip: 0,
  rightX: 182,
  rightY: 189,
  rightAngle: 2.08,
  rightSpread: 0.05,
  rightBend: 1,
  rightGrip: 0,
  palm: 0,
  star: 0,
  log: 0,
  thought: 0,
  greeting: 0,
  magnifier: 0,
  tilt: 0,
  pencil: 0,
  receiver: 0,
  telescope: 0,
  leap: 0,
};

export type Channel = keyof typeof rest;
export type FullPose = Record<Channel, number>;
export type Pose = Partial<FullPose>;
export type Side = "left" | "right";

export const channels = Object.keys(rest) as Channel[];

type Spring = readonly [stiffness: number, damping: number];

const body: Spring = [90, 14];
const hand: Spring = [230, 23];
const angle: Spring = [170, 18];
const tail: Spring = [55, 7];
const eyes: Spring = [420, 38];
const jump: Spring = [1500, 76];
const prop: Spring = [160, 19];

const springs: Partial<Record<Channel, Spring>> = {
  ears: [190, 11],
  lid: eyes,
  happy: eyes,
  gazeX: eyes,
  gazeY: eyes,
  open: hand,
  tail,
  tailCurl: tail,
  squash: jump,
  lift: jump,
  leftX: hand,
  leftY: hand,
  rightX: hand,
  rightY: hand,
  leftAngle: angle,
  rightAngle: angle,
  leftBend: angle,
  rightBend: angle,
  leftSpread: angle,
  rightSpread: angle,
  star: prop,
  log: prop,
  thought: prop,
  greeting: prop,
  magnifier: [420, 38],
  tilt: angle,
  pencil: prop,
  receiver: [420, 38],
  telescope: [420, 38],
  leap: hand,
};

export const springOf = (channel: Channel) => springs[channel] ?? body;

export const energetic: readonly Channel[] = [
  "lift",
  "squash",
  "lean",
  "tail",
  "tailCurl",
  "headTurn",
  "headX",
  "headY",
  "ears",
];
