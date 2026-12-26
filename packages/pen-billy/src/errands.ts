import { clamp, lerp, smooth } from "./curves";
import { breathing, flag } from "./moment";
import type { Act } from "./moment";
import type { Pose } from "./pose";

export const peek: Act = ({ since }) => {
  const isRight = since > 0.3;
  return {
    faceX: isRight ? 0.9 : -0.9,
    gazeX: isRight ? 1 : -1,
    gazeY: -0.1,
    headTurn: isRight ? 0.04 : -0.04,
    browLeft: 5,
    browRight: 5,
    ears: 0.12,
    smile: 0.6,
  };
};

export const popAir = 0.42;
export const hiddenDepth = 264;
const popRise = 53;
const landing = 0.16;

export const popHeight = (share: number) => {
  const half = hiddenDepth + 2 * popRise;
  const pull = half + Math.sqrt(half ** 2 - hiddenDepth ** 2);
  return -hiddenDepth + (pull + hiddenDepth) * share - pull * share ** 2;
};

const armsOut: Pose = {
  leftX: 76,
  leftY: 122,
  leftAngle: 4.3,
  leftSpread: 0.9,
  leftBend: -1,
  rightX: 240,
  rightY: 120,
  rightAngle: -1.2,
  rightSpread: 0.9,
  rightBend: -1,
};

const landed: Pose = {
  squash: 0.18,
  headY: 9,
  lid: 0.6,
  smile: 1,
  leftX: 104,
  leftY: 182,
  leftAngle: 2.7,
  leftSpread: 0.6,
  rightX: 214,
  rightY: 178,
  rightAngle: 0.3,
  rightSpread: 0.6,
};

export const pop: Act = ({ since }) => {
  if (since < popAir * 0.95) {
    const falls = smooth((since - popAir * 0.45) / (popAir * 0.4));
    return {
      ...armsOut,
      leap: 1,
      squash: lerp(-0.14, -0.05, falls),
      headY: lerp(3, -4, falls),
      faceY: lerp(-0.4, 0.4, falls),
      faceX: 0.2,
      gazeX: 0.1,
      open: 1,
      smile: 1,
      browLeft: 6,
      browRight: 6,
      ears: lerp(-0.16, 0.34, falls),
      tail: lerp(-0.3, 0.3, falls),
      tailCurl: lerp(-0.24, 0.3, falls),
    };
  }
  return since < popAir + landing ? landed : { smile: 1, open: 0.3 };
};

export const dropAir = 0.34;

export const drop: Act = ({ since }) =>
  since < dropAir
    ? {
        leap: 1,
        squash: -0.05,
        leftX: 98,
        leftY: 164,
        leftAngle: 3.2,
        leftSpread: 0.6,
        rightX: 226,
        rightY: 160,
        rightAngle: -0.3,
        rightSpread: 0.6,
        rightBend: -1,
        faceX: 0.5,
        faceY: 0.7,
        gazeX: 0.5,
        gazeY: 0.9,
        ears: 0.3,
        smile: 1,
        tail: 0.16,
        tailCurl: 0.18,
      }
    : {
        squash: since < dropAir + landing ? 0.1 : 0,
        faceX: 0.7,
        gazeX: 0.8,
        gazeY: 0.3,
        smile: 1,
      };

const duckRises = 0.09;

export const duck: Act = ({ since }) => ({
  ...armsOut,
  leap: 1,
  squash: since < duckRises ? -0.05 : -0.12,
  lid: since < duckRises ? 0 : 1,
  headY: since < duckRises ? 0 : -5,
  smile: 1,
  open: 0.5,
  browLeft: 5,
  browRight: 5,
  ears: since < duckRises ? 0 : 0.4,
  tail: 0.3,
  tailCurl: 0.3,
});

const readSeconds = 0.46;

export const read: Act = ({ since, time }) => {
  if (since < readSeconds) {
    return {
      faceX: -1.35,
      faceY: 0.15,
      gazeX: lerp(-1, -0.6, since / readSeconds),
      gazeY: 0.3,
      headTurn: -0.075,
      headX: -6,
      headY: -1,
      lean: -3.6,
      ears: 0.1,
      browLeft: 4,
      browRight: 4,
      smile: 0.4,
      leftX: 74,
      leftY: 146 - breathing(time),
      leftAngle: 3.9,
      leftSpread: 0.35,
      leftBend: -1,
      tailCurl: 0.1,
    };
  }
  const nod = Math.sin(clamp((since - readSeconds) / 0.3) * Math.PI);
  return {
    faceX: 0.5,
    faceY: nod * 0.5,
    gazeX: 0.5,
    headY: nod * 6 - 1,
    lean: 1.5,
    browLeft: 4,
    browRight: 4,
    smile: 1,
    open: 0.35,
    ears: 0.08,
  };
};

export const searchRound = 0.5;
export const searchRefuses = 2;
const refusesFrom = 0.25;

const atEye: Pose = {
  magnifier: 1,
  leftX: 108,
  leftY: 132,
  leftAngle: -0.95,
  leftGrip: 0.9,
  leftSpread: 0,
  leftBend: -1,
};

const pencilReady: Pose = {
  pencil: 1,
  tilt: -0.35,
  rightX: 236,
  rightY: 146,
  rightAngle: -0.4,
  rightGrip: 0.9,
  rightSpread: 0,
  rightBend: -1,
};

const refusing = (at: number): Pose => {
  const swing = Math.sin(((at - refusesFrom) / refusesFrom) * Math.PI * 2);
  return {
    rightX: 242 + swing * 13,
    rightY: 138 - Math.abs(swing) * 6,
    tilt: -0.1 + swing * 0.4,
    headTurn: swing * 0.085,
    headX: swing * 3,
    lean: 0,
    smile: -0.5,
    browLeft: -3,
    browRight: -3,
  };
};

const finding: Pose = {
  lean: 5,
  headY: -5,
  headTurn: -0.02,
  smile: 1,
  open: 0.7,
  ears: 0.2,
  browLeft: 6,
  browRight: 6,
  tail: 0.12,
  tailCurl: 0.14,
};

export const search: Act = ({ since }) => {
  const at = since % searchRound;
  const isRefusing = since < searchRound * searchRefuses && at >= refusesFrom;
  const isFinding = since >= searchRound * searchRefuses + refusesFrom / 2;
  return {
    ...atEye,
    ...pencilReady,
    faceX: 1,
    faceY: 0.35,
    gazeX: 0.9,
    gazeY: 0.45,
    headTurn: 0.05,
    headX: 5,
    headY: 2,
    lean: 6,
    smile: 0.25,
    ...(isRefusing && refusing(at)),
    ...(isFinding && finding),
  };
};

export const callPicksUp = 0.17;
export const callHangsUp = 1.5;

const atPhone: Pose = {
  rightX: 250,
  rightY: 160,
  rightAngle: 0.1,
  rightBend: -0.6,
  lean: 6,
  faceX: 1,
  faceY: 0.35,
  gazeX: 1,
  gazeY: 0.5,
  smile: 0.7,
};

export const call: Act = ({ since }) => {
  const isTalking = since >= callPicksUp && since < callHangsUp;
  if (!isTalking) {
    const isDone = since >= callHangsUp + 0.2;
    return {
      ...atPhone,
      ...(isDone && { lean: 1, faceX: 0.4, faceY: 0, gazeX: 0.3, gazeY: 0 }),
      happy: flag(isDone),
      smile: 1,
      browLeft: 4,
      browRight: 4,
      leftX: 131,
      leftY: 188,
    };
  }
  const speaks = Math.max(0, Math.sin(since * 15));
  return {
    receiver: 1,
    rightX: 216,
    rightY: 122,
    rightAngle: -1.1,
    rightGrip: 0.9,
    rightSpread: 0,
    rightBend: -1,
    leftX: 104,
    leftY: 168 + Math.sin(since * 7) * 9,
    leftAngle: 3.1,
    leftSpread: 0.6,
    faceX: -0.25,
    faceY: 0.05,
    gazeX: -0.3,
    gazeY: -0.25,
    headTurn: 0.05 + Math.sin(since * 7) * 0.02,
    headY: speaks * 2,
    open: speaks * 0.75,
    smile: 0.7,
    browLeft: 3 + speaks * 3,
    browRight: 3 + speaks * 3,
    tail: Math.sin(since * 7) * 0.08,
    tailCurl: Math.sin(since * 7 - 1) * 0.12,
  };
};

export const spySurprises = 1.25;

export const spy: Act = ({ since }) => {
  const isSurprised = since >= spySurprises;
  const scans = Math.sin(since * 5);
  return {
    telescope: 1,
    rightX: isSurprised ? 230 : 234,
    rightY: 122,
    rightAngle: -0.95,
    rightGrip: 0.85,
    rightSpread: 0.1,
    rightBend: -0.9,
    leftX: isSurprised ? 84 : 131,
    leftY: isSurprised ? 136 : 188,
    leftAngle: isSurprised ? 3.9 : 1.05,
    leftSpread: isSurprised ? 0.9 : 0.05,
    leftBend: isSurprised ? -1 : 1,
    lean: isSurprised ? -3 : 7,
    headX: isSurprised ? -4 : 6,
    headY: isSurprised ? -6 : 1,
    headTurn: isSurprised ? -0.05 : 0.02 + scans * 0.025,
    faceX: 1,
    faceY: isSurprised ? -0.3 : 0.1,
    gazeX: 1,
    gazeY: isSurprised ? -0.2 : 0.1,
    browLeft: isSurprised ? 7 : -2,
    browRight: isSurprised ? 7 : 0,
    ears: isSurprised ? 0.34 : 0.06,
    open: isSurprised ? 0.8 : 0,
    smile: isSurprised ? 0.2 : 0.4,
    tail: isSurprised ? 0.24 : scans * 0.05,
    tailCurl: isSurprised ? 0.24 : 0.1,
  };
};

export const markSeconds = 0.72;

const markingAt: Pose = {
  pencil: 1,
  tilt: 0.72,
  rightGrip: 0.9,
  rightSpread: 0,
  rightBend: -0.4,
  rightX: 246,
  rightY: 178,
  rightAngle: 0.5,
  leftX: 131,
  leftY: 188,
  lean: 7,
  headX: 5,
  headY: 3,
  headTurn: 0.07,
  faceX: 1,
  faceY: 0.6,
  gazeX: 1,
  gazeY: 0.8,
  browLeft: -2,
  browRight: -2,
  smile: 0.5,
  open: 0.12,
  tail: -0.08,
  tailCurl: -0.1,
};

const cheeringAt = (since: number): Pose => {
  const cheers = Math.sin(since * 12);
  return {
    ...markingAt,
    tilt: -0.5,
    rightBend: -1,
    rightX: 238,
    rightY: 128 + cheers * 2,
    rightAngle: -0.9,
    lean: 1,
    headX: 0,
    headY: -3 + cheers * 1.4,
    headTurn: -0.02,
    faceY: 0,
    gazeX: 0.4,
    gazeY: 0,
    browLeft: 5,
    browRight: 5,
    smile: 1,
    happy: 1,
    open: 0.6,
    tail: cheers * 0.1,
    tailCurl: cheers * 0.12,
  };
};

export const mark: Act = ({ since }) =>
  since < markSeconds ? markingAt : cheeringAt(since);

export const write: Act = ({ since }) => ({
  ...markingAt,
  headY: 3 + Math.sin(since * 16) * 1.2,
  tail: Math.sin(since * 8) * 0.12,
  tailCurl: Math.sin(since * 8 - 1) * 0.14,
});

const tickLands = 0.09;

export const tick: Act = ({ since }) => {
  const isDown = since < tickLands;
  return {
    pencil: 1,
    tilt: isDown ? 0.72 : 0.3,
    rightX: 246,
    rightY: isDown ? 178 : 150,
    rightAngle: isDown ? 0.5 : -0.2,
    rightGrip: 0.9,
    rightSpread: 0,
    rightBend: -0.4,
    leftX: isDown ? 120 : 84,
    leftY: isDown ? 186 : 140,
    leftAngle: isDown ? 1.6 : 3.6,
    leftSpread: 0.6,
    leap: flag(!isDown),
    squash: isDown ? 0.16 : -0.1,
    lean: 6,
    headX: 4,
    headY: isDown ? 6 : -3,
    faceX: 0.9,
    faceY: 0.6,
    gazeX: 0.9,
    gazeY: 0.9,
    ears: isDown ? -0.1 : 0.4,
    browLeft: -2,
    browRight: -2,
    smile: 1,
    open: 0.4,
    tail: isDown ? -0.2 : 0.3,
    tailCurl: isDown ? -0.2 : 0.3,
  };
};
