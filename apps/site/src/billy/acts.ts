import { clamp, lerp, smooth } from "./curves";
import { rest } from "./pose";
import type { Pose } from "./pose";

export interface Moment {
  time: number;
  since: number;
  look: readonly [x: number, y: number];
  turn: readonly [x: number, y: number];
}

type Act = (moment: Moment) => Pose;
type Frames = readonly (readonly [at: number, value: number])[];

const along = (time: number, frames: Frames) => {
  const next = frames.findIndex(([at]) => at > time);
  if (next === -1) {
    return frames.at(-1)?.[1] ?? 0;
  }
  const [to, toValue] = frames[next];
  const [from, fromValue] = frames[Math.max(0, next - 1)];
  return to === from
    ? toValue
    : lerp(fromValue, toValue, smooth((time - from) / (to - from)));
};

const breathing = (time: number) => {
  const share = (time / 3.4) % 1;
  return share < 0.4
    ? smooth(share / 0.4) * 2 - 1
    : 1 - smooth((share - 0.4) / 0.5) * 2;
};

const flag = (isOn: boolean) => (isOn ? 1 : 0);

const idle: Act = ({ time, look: [lookX, lookY], turn: [turnX, turnY] }) => {
  const breath = breathing(time);
  const shift = Math.sin(time * 0.43) + Math.sin(time * 0.27 + 1) * 0.7;
  const cycle = time % 13.4;
  const pat = flag(cycle > 8 && cycle < 9.7);
  const flop = flag(cycle > 4.1 && cycle < 4.45);
  const brow = flag(turnY < -0.3) * 3;
  return {
    faceX: turnX,
    faceY: turnY,
    gazeX: lerp(lookX, -0.1, pat),
    gazeY: lerp(lookY * 0.8, 0.8, pat),
    headTurn: turnX * 0.05 + shift * 0.008,
    headX: turnX * 2.6,
    headY: -breath * 1.3 + pat * 3,
    lean: shift * 1.1 + turnX * 1.2,
    tail: Math.sin(time * 0.8) * 0.02 + flop * 0.17,
    tailCurl: Math.sin(time * 0.8 - 1) * 0.05,
    leftY: rest.leftY - breath * 1.1,
    leftSpread: 0.08,
    rightX: rest.rightX - pat * 9,
    rightY:
      rest.rightY -
      breath * 1.1 -
      pat * (1 + Math.max(0, Math.sin(cycle * 7.5)) * 8),
    rightAngle: rest.rightAngle + pat * 0.35,
    rightSpread: 0.08 + pat * 0.15,
    smile: 0.15 + pat * 0.6,
    lid: pat * 0.3,
    browLeft: brow,
    browRight: brow,
  };
};

const hello: Act = ({ since, time }) => {
  if (since < 0.18) {
    return { headY: 4, squash: 0.03, rightY: 194, gazeX: 0.1, smile: 0.5 };
  }
  const fade = 1 - smooth((since - 1.9) / 0.7);
  const swing = Math.sin(since * 8.6) * fade;
  const late = Math.sin(since * 8.6 - 0.9) * fade;
  return {
    rightX: 238 + swing * 8,
    rightY: 122 - Math.abs(swing) * 1.5,
    rightAngle: -1.24 + late * 0.4,
    rightSpread: 0.9,
    rightBend: -1,
    palm: 1,
    headTurn: -0.06 + late * 0.012,
    headY: -3,
    faceX: 0.35,
    gazeX: 0.1,
    happy: flag(since > 0.55 && since < 2.2),
    open: 0.55 * fade,
    smile: 1,
    browLeft: 4 * fade,
    browRight: 4 * fade,
    lean: 2.4,
    tail: late * 0.06,
    tailCurl: late * 0.1,
    greeting: fade,
    leftX: 134,
    leftY: 191 - breathing(time),
  };
};

const think: Act = ({ since, time }) => {
  const glance = since % 4.2 < 2.3 ? 1 : -0.7;
  const tap = flag(since % 3.8 > 2.4) * Math.max(0, Math.sin(since * 7));
  return {
    rightX: 206,
    rightY: 147,
    rightAngle: -2.24 + tap * 0.13,
    rightSpread: 0.12,
    rightGrip: 0.25 + tap * 0.35,
    rightBend: -1,
    leftX: 163,
    leftY: 184,
    leftAngle: 0.06,
    leftSpread: 0.1,
    leftGrip: 0.2,
    headTurn: -0.075 * glance,
    headX: glance * 1.5,
    headY: -1 + Math.sin(time * 1.7),
    faceX: glance * 0.7,
    faceY: -0.7,
    gazeX: glance * 0.8,
    gazeY: -0.85,
    browLeft: 6,
    browRight: -1,
    smile: -0.35,
    lean: -1.5,
    tail: tap * 0.07,
    tailCurl: Math.sin(since * 2.2) * 0.12,
    thought: 1,
  };
};

export const gnawRound = 2.5;
export const gnawBite = 1.35;

const holdingLog: Pose = {
  log: 1,
  leftX: 141,
  leftAngle: 0.02,
  leftGrip: 0.55,
  rightX: 190,
  rightAngle: 2.98,
  rightGrip: 0.55,
  rightBend: 0.75,
};

const bitingLog = (beat: number): Pose => {
  const bite = Math.max(0, Math.sin(beat * 18.6));
  return {
    ...holdingLog,
    leftY: 197 - bite,
    rightY: 166 - bite * 1.5,
    headY: 1 + bite * 5,
    headTurn: 0.035 + bite * 0.03,
    headX: 1,
    faceY: 0.55,
    faceX: 0.15,
    gazeX: 0.1,
    gazeY: 0.75,
    open: 0.42 * (1 - bite),
    smile: 0.1,
    lid: 0.18,
    browLeft: -2,
    browRight: -2,
    lean: 1 + bite * 1.5,
    tailCurl: bite * 0.08,
    ears: bite * 0.07,
  };
};

const chewingWood = (beat: number, since: number): Pose => {
  const chew = Math.abs(Math.sin(beat * 13));
  return {
    ...holdingLog,
    leftY: 197,
    rightY: 166,
    headY: -3 + chew * 1.4,
    headTurn: -0.03,
    headX: -1,
    faceY: -0.1,
    faceX: 0.15,
    gazeX: 0.1,
    open: chew * 0.2,
    smile: 0.7,
    happy: 0.9,
    browLeft: 2,
    browRight: 2,
    lean: 1,
    tail: Math.sin(since * 6) * 0.08,
  };
};

const gnaw: Act = ({ since }) => {
  const beat = since % gnawRound;
  return beat < gnawBite ? bitingLog(beat) : chewingWood(beat, since);
};

const jumpBegins = 0.2;
const jumpEnds = 0.78;
const landed = 0.95;
const cheerEnds = 1.7;

const crouch: Pose = {
  squash: 0.13,
  rightX: 216,
  rightY: 160,
  rightAngle: -1.2,
  rightBend: -1,
  leftX: 100,
  leftY: 176,
  leftAngle: 2.6,
  headY: 6,
  smile: 1,
  happy: 1,
  open: 0.75,
};

const armUp = (since: number): Pose => ({
  rightX: 237 + Math.sin(since * 1.6) * 1.5,
  rightY: 117,
  rightAngle: -1.2 + Math.sin(since * 1.6 - 0.6) * 0.07,
  rightSpread: 0.3,
  rightGrip: 0.35,
  rightBend: -1,
  faceX: 0.4,
  faceY: -0.25,
  headY: -3,
  smile: 1,
});

const cheer: Act = ({ since }) => {
  if (since < jumpBegins) {
    return crouch;
  }
  if (since > cheerEnds) {
    return {
      ...armUp(since),
      headTurn: 0.05,
      gazeX: 0.95,
      gazeY: -0.35,
      browLeft: 2,
      browRight: 2,
    };
  }
  const isInAir = since < jumpEnds;
  const isLanding = !isInAir && since < landed;
  const share = clamp((since - jumpBegins) / (jumpEnds - jumpBegins));
  return {
    ...armUp(since),
    squash: isInAir ? -0.06 : flag(isLanding) * 0.12,
    lift: 4 * share * (1 - share) * 32,
    leftX: 76,
    leftY: 124 + Math.sin(since * 13) * 3,
    leftAngle: 4.25,
    leftSpread: 0.9,
    leftBend: -1,
    headTurn: -0.02,
    headY: isLanding ? 6 : -3,
    gazeX: 0.4,
    happy: 1,
    open: isInAir ? 1.05 : 0.75,
    browLeft: 5,
    browRight: 5,
    tail: Math.sin(since * 9) * 0.12,
    tailCurl: Math.sin(since * 9 - 1) * 0.18,
    ears: flag(isInAir) * 0.16,
  };
};

const proud: Act = (moment) => ({ ...cheer(moment), star: 1 });

const asleepAfter = 1.6;

const sleep: Act = ({ since }) => {
  const breath = Math.sin(since * 1.5);
  const isYawning = since < 1.35;
  const settled = flag(since > asleepAfter);
  return {
    open:
      along(since, [
        [0, 0],
        [0.4, 1.35],
        [0.95, 1.3],
        [1.35, 0.06],
      ]) +
      flag(!isYawning) * (0.05 + breath * 0.05),
    smile: 0.3,
    lid: along(since, [
      [0, 0.2],
      [0.35, 0.97],
      [1.1, 0.97],
      [1.4, 0.55],
      [1.9, 1],
    ]),
    browLeft: flag(isYawning) * 6,
    browRight: flag(isYawning) * 5,
    headY:
      along(since, [
        [0, 0],
        [0.4, -5],
        [1, -4],
        [2.1, 11],
      ]) -
      settled * breath * 1.8,
    headTurn: along(since, [
      [0, 0],
      [0.4, -0.1],
      [1, -0.08],
      [2.2, 0.085],
    ]),
    headX: settled * 3,
    faceX: 0.2,
    faceY: along(since, [
      [0, 0],
      [0.4, -0.7],
      [1.2, -0.5],
      [2.1, 0.8],
    ]),
    rightX: along(since, [
      [0, 182],
      [0.35, 209],
      [1.05, 209],
      [1.6, 180],
    ]),
    rightY: along(since, [
      [0, 189],
      [0.35, 146],
      [1.05, 146],
      [1.6, 192],
    ]),
    rightAngle: along(since, [
      [0, 2.08],
      [0.3, -2.3],
      [1.05, -2.3],
      [1.6, 2.2],
    ]),
    rightBend: since > 0.12 && since < 1.25 ? -1 : 1,
    rightSpread: flag(isYawning) * 0.25,
    leftY: 191,
    squash: settled * (0.035 - breath * 0.012),
    lean: lerp(-1, 2, settled),
    tail: settled * -0.08,
    tailCurl: settled * (-0.16 + breath * 0.02),
    dream: flag(since > 2),
  };
};

export const acts = {
  idle,
  hello,
  think,
  gnaw,
  hop: cheer,
  proud,
  sleep,
} satisfies Record<string, Act>;

export type Mood = keyof typeof acts;

export const lengthOf: Partial<Record<Mood, number>> = { hello: 3, hop: 1.75 };

export const stillAt: Record<Mood, number> = {
  idle: 0.5,
  hello: 1.15,
  think: 1.3,
  gnaw: 0.55,
  hop: 1.3,
  proud: 2.4,
  sleep: 3.4,
};
