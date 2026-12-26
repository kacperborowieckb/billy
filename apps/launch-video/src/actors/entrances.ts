import { fullTurn, lerp, smooth } from "@repo/pen-billy/curves";
import type { Point } from "@repo/pen-billy/curves";
import { hiddenDepth, popAir, popHeight } from "@repo/pen-billy/errands";
import { easeInOut, shareOf } from "@repo/pen-paper/timing";
import type { Span } from "@repo/pen-paper/timing";

import { cruise } from "../story/timing";

export const duckSeconds = 0.3;

export const billyScale = 1.25;

const hidden = hiddenDepth * billyScale;
const duckRise = 18;

const sunk = (share: number) => {
  const push = 2 * duckRise + 2 * Math.sqrt(duckRise ** 2 + duckRise * hidden);
  return push * share - (hidden + push) * share ** 2;
};

interface Move {
  lands: number;
  seconds: number;
  x: number;
  line: number;
}

export interface Hop extends Move {
  kind: "hop";
  height: number;
}

export interface Leap extends Move {
  kind: "leap";
  height: number;
  turns: number;
}

interface Words {
  left: number;
  right: number;
}

export interface Run extends Move {
  kind: "run";
  over: Words;
}

export type Step = Hop | Leap | Run;

export interface Visit {
  x: number;
  line: number;
  comes: number;
  goes: number;
  steps?: readonly Step[];
  looksBack?: readonly Span[];
}

export interface Leg {
  from: Point;
  step: Step;
  span: Span;
}

export const landsAt = ({ comes }: Visit) => comes + popAir;

const tiny = 1e-6;

export const isSeenAt = ({ comes, goes }: Visit, time: number) =>
  time + tiny >= comes && time + tiny < goes + duckSeconds;

export const legsOf = ({ x, line, steps = [] }: Visit): Leg[] =>
  steps.map((step, index) => {
    const before = steps[index - 1] ?? { x, line };
    return {
      from: [before.x, before.line],
      step,
      span: { from: step.lands - step.seconds, to: step.lands },
    };
  });

export const runOf = (visit: Visit, time: number) =>
  legsOf(visit).find(
    ({ step, span }) =>
      step.kind === "run" && time > span.from && time <= span.to
  );

const topOfWords = 62;
const climbsWithin = 110;

const heightOver = ({ left, right }: Words, x: number) =>
  topOfWords *
  smooth((x - left) / climbsWithin + 1) *
  smooth((right - x) / climbsWithin + 1);

const steppedAt = (visit: Visit, time: number): Point => {
  const leg = legsOf(visit).find(({ step }) => step.lands > time);
  if (!leg) {
    const { x, line } = visit.steps?.at(-1) ?? visit;
    return [x, line];
  }
  const {
    from: [x, line],
    step,
    span,
  } = leg;
  const share = shareOf(span, time);
  if (step.kind === "run") {
    const at = lerp(x, step.x, cruise(share));
    return [at, line - heightOver(step.over, at)];
  }
  return [
    lerp(x, step.x, share),
    lerp(line, step.line, share ** 2) - Math.sin(share * Math.PI) * step.height,
  ];
};

export const spinAt = (visit: Visit, time: number) => {
  const leap = legsOf(visit).find(
    ({ step, span }) =>
      step.kind === "leap" && time > span.from && time < span.to
  );
  return leap?.step.kind === "leap"
    ? leap.step.turns * fullTurn * easeInOut(shareOf(leap.span, time))
    : 0;
};

const turnSeconds = 0.17;
const thinnest = 0.62;

const turnedAt = ({ from, to }: Span, time: number) =>
  shareOf({ from, to: from + turnSeconds }, time) -
  shareOf({ from: to - turnSeconds / 2, to: to + turnSeconds / 2 }, time);

export const facingAt = (visit: Visit, time: number) => {
  const goesBack = legsOf(visit)
    .filter(({ from, step }) => step.x < from[0])
    .map(({ span }) => span);
  const turned = Math.max(
    0,
    ...[...goesBack, ...(visit.looksBack ?? [])].map((span) =>
      turnedAt(span, time)
    )
  );
  const facing = Math.cos(turned * Math.PI);
  return Math.abs(facing) < thinnest ? thinnest : facing;
};

export const lineUnder = (visit: Visit, time: number) =>
  visit.steps?.findLast(({ lands }) => lands <= time)?.line ?? visit.line;

const heightOf = (visit: Visit, time: number) => {
  const { comes, goes } = visit;
  return time >= goes
    ? sunk(shareOf({ from: goes, to: goes + duckSeconds }, time))
    : popHeight(shareOf({ from: comes, to: landsAt(visit) }, time)) *
        billyScale;
};

export const placeOf = (visit: Visit, time: number): Point => {
  const [x, y] = steppedAt(visit, time);
  return [x, y - heightOf(visit, time)];
};

export const isBehindLine = (visit: Visit, time: number) =>
  time < landsAt(visit) || time >= visit.goes;
