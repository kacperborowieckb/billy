import { clamp, fullTurn, lerp, smooth } from "./curves";
import type { Pose } from "./pose";

const unitsPerWidth = 288;
const walkingSize = 0.92;
const quickestSteps = 3;
const slowestWalk = 0.03;
const runsFrom = 0.7;
const runsFully = 1.9;
const sitsDownAfter = 0.16;

export interface Step {
  x: number;
  lift: number;
  angle: number;
}

export type Leg = "nearHind" | "farHind" | "nearFront" | "farFront";

export interface Stride {
  crawl: number;
  size: number;
  hipsRise: number;
  chestRise: number;
  air: number;
  steps: Record<Leg, Step>;
  pose: Pose;
}

interface Pace {
  phase: number;
  run: number;
  reach: number;
  contact: number;
  backing: number;
}

interface Foot {
  startsAt: number;
  toe: number;
  heel: number;
  lift: number;
}

const feet: Record<Leg, Foot> = {
  nearHind: { startsAt: 0, toe: 36, heel: 14, lift: 14 },
  farHind: { startsAt: 0.5, toe: 36, heel: 14, lift: 14 },
  nearFront: { startsAt: 0.5, toe: 22, heel: 9, lift: 16 },
  farFront: { startsAt: 0, toe: 22, heel: 9, lift: 16 },
};

const landingAngle = -0.22;
const pushingAngle = 0.5;

const stepOf = (leg: Leg, { phase, run, reach, contact }: Pace): Step => {
  const { startsAt, toe, heel, lift } = feet[leg];
  const at = (((phase - startsAt) % 1) + 1) % 1;
  const clearanceOf = (angle: number) =>
    Math.max(toe * Math.sin(angle), -heel * Math.sin(angle));
  if (at < contact) {
    const share = at / contact;
    const angle =
      landingAngle * (1 - smooth(share / 0.2)) +
      pushingAngle * smooth((share - 0.6) / 0.4);
    return { x: reach * (1 - 2 * share), lift: clearanceOf(angle), angle };
  }
  const share = (at - contact) / (1 - contact);
  const angle =
    lerp(pushingAngle, landingAngle, smooth(share)) +
    Math.sin(clamp(share / 0.65) * Math.PI) * 0.24;
  return {
    x: lerp(-reach, reach, smooth(share)),
    lift:
      clearanceOf(angle) + Math.sin(share * Math.PI) * lift * lerp(1, 1.2, run),
    angle,
  };
};

const waveAt = (phase: number, peak: number) =>
  Math.cos((phase - peak) * fullTurn);
const twiceAt = (phase: number, peak: number) => waveAt(phase * 2, peak * 2);

const riseAt = ({ phase, run }: Pace, peak: number) =>
  twiceAt(phase, peak) * lerp(4, 5, run);
const airAt = ({ phase, run }: Pace) => (1 + twiceAt(phase, 0.36)) * 3 * run;

const poseAt = (pace: Pace): Pose => {
  const { phase, run, backing } = pace;
  const nod = twiceAt(phase, 0.2);
  return {
    lift: 0,
    squash: 0,
    lean: 0,
    headX: 0,
    headY: -riseAt(pace, 0.38) - airAt(pace) - twiceAt(phase, 0.45) * 1.5,
    headTurn: lerp(-0.04, -0.01, run) - backing * 0.05 + nod * 0.03,
    faceX: lerp(0.6, -1.6, backing),
    faceY: 0.15,
    gazeX: lerp(0.4, -1, backing),
    gazeY: 0,
    lid: 0,
    happy: 0,
    smile: lerp(0.9, 1, run),
    open: 0.4 * run,
    browLeft: 2 * run,
    browRight: 2 * run,
    ears: lerp(0.08, 0.16, run) * (0.4 + twiceAt(phase, 0.58)),
    tail: -0.69 + twiceAt(phase, 0.4) * 0.1,
    tailCurl: twiceAt(phase, 0.57) * 0.11,
    palm: 0,
    star: 0,
    log: 0,
    thought: 0,
    greeting: 0,
  };
};

export class Gait {
  private phase = 0;
  private speed = 0;
  private travelled = 0;
  private stillFor = 1;
  private backing = 0;
  private crawl = 0;

  walk(distance: number) {
    this.travelled += distance;
  }

  settle() {
    this.speed = 0;
    this.travelled = 0;
    this.stillFor = sitsDownAfter;
  }

  advance(seconds: number) {
    if (seconds <= 0) {
      return;
    }
    const measured = this.travelled / seconds;
    this.travelled = 0;
    this.speed = lerp(this.speed, measured, 1 - Math.exp(-seconds * 11));
    const isMoving = Math.abs(this.speed) > slowestWalk;
    this.stillFor = isMoving ? 0 : this.stillFor + seconds;
    const isUp = this.stillFor < sitsDownAfter;
    this.crawl = lerp(this.crawl, isUp ? 1 : 0, 1 - Math.exp(-seconds * 13));
    if (this.crawl < 0.004) {
      this.crawl = 0;
    }
    this.backing = lerp(
      this.backing,
      this.speed < -slowestWalk ? 1 : 0,
      1 - Math.exp(-seconds * 7)
    );
    const { reach, contact } = this.pace;
    const distance = (Math.abs(this.speed) * unitsPerWidth) / walkingSize;
    const stepsPerSecond = (distance * contact) / (2 * reach);
    this.phase +=
      Math.sign(this.speed) * Math.min(quickestSteps, stepsPerSecond) * seconds;
  }

  private get pace(): Pace {
    const speed = Math.abs(this.speed);
    const run = smooth((speed - runsFrom) / (runsFully - runsFrom));
    return {
      phase: this.phase,
      run,
      reach: 4 + 20 * (1 - Math.exp(-speed * 2)),
      contact: lerp(0.54, 0.42, run),
      backing: this.backing,
    };
  }

  get stride(): Stride {
    const { pace, crawl } = this;
    const air = airAt(pace);
    return {
      crawl,
      size: lerp(1, walkingSize, crawl),
      hipsRise: riseAt(pace, 0.36) + air,
      chestRise: riseAt(pace, 0.38) + air,
      air,
      steps: {
        nearHind: stepOf("nearHind", pace),
        farHind: stepOf("farHind", pace),
        nearFront: stepOf("nearFront", pace),
        farFront: stepOf("farFront", pace),
      },
      pose: poseAt(pace),
    };
  }
}

const resting: Step = { x: 0, lift: 0, angle: 0 };

export const seated: Stride = {
  crawl: 0,
  size: 1,
  hipsRise: 0,
  chestRise: 0,
  air: 0,
  steps: {
    nearHind: resting,
    farHind: resting,
    nearFront: resting,
    farFront: resting,
  },
  pose: {},
};
