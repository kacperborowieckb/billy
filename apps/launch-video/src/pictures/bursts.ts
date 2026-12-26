import type { Outline, Point } from "@repo/pen-billy/curves";
import { lerp } from "@repo/pen-billy/curves";

import { duckSeconds, landsAt, legsOf, lineUnder } from "../actors/entrances";
import type { Leg, Visit } from "../actors/entrances";
import { interruption, visits } from "../actors/script";
import { tracedLine } from "../ink/sketch";
import { brand } from "../palette";
import { easeOut } from "../story/timing";
import type { Paint } from "./paint";

const burstSeconds = 0.36;
const halfWidth = 98;

const upward: readonly number[] = [-2.75, -2.35, -0.79, -0.39];
const sideways: readonly number[] = [-3.02, -2.8, -0.34, -0.12];

const behindLeftRun: readonly number[] = [-0.62, -0.34, -0.1];
const behindRightRun: readonly number[] = [-3.04, -2.8, -2.52];

interface Burst {
  at: number;
  from: Point;
  angles: readonly number[];
}

const burstOfLeg = ({ from, step, span }: Leg): Burst =>
  step.kind === "run"
    ? {
        at: span.from + 0.02,
        from,
        angles: step.x < from[0] ? behindLeftRun : behindRightRun,
      }
    : { at: step.lands, from: [step.x, step.line], angles: sideways };

const burstsOf = (visit: Visit): Burst[] => {
  const { x, line, comes, goes } = visit;
  return [
    { at: comes + 0.02, from: [x, line], angles: upward },
    { at: landsAt(visit), from: [x, line], angles: sideways },
    {
      at: goes + duckSeconds * 0.8,
      from: [x, lineUnder(visit, goes)],
      angles: upward,
    },
    ...legsOf(visit).map(burstOfLeg),
  ];
};

const bursts = visits.flatMap(burstsOf);

const ray = (from: Point, angle: number, share: number): Outline => {
  const reach = easeOut(share);
  return [lerp(6, 40, reach), lerp(30, 62, reach)].map((away): Point => [
    from[0] + Math.cos(angle) * away,
    from[1] + Math.sin(angle) * away,
  ]);
};

const surpriseSeconds = 0.6;
const surpriseRays = 13;
const chest = 172;

const paintSurprise = (context: Paint, time: number) => {
  const share = (time - interruption.comes - 0.1) / surpriseSeconds;
  if (share <= 0 || share >= 1) {
    return;
  }
  const reach = easeOut(share);
  for (let index = 0; index < surpriseRays; index += 1) {
    const angle = Math.PI * (0.98 + (index / (surpriseRays - 1)) * 1.04);
    const isLong = index % 2 === 0;
    const line = [lerp(176, 222, reach), lerp(194, isLong ? 286 : 258, reach)];
    tracedLine(
      context,
      line.map((away): Point => [
        interruption.x + Math.cos(angle) * away,
        interruption.line - chest + Math.sin(angle) * away,
      ]),
      { color: brand.accent, width: 6, alpha: 1 - share ** 3 }
    );
  }
};

export const paintBursts = (context: Paint, time: number) => {
  paintSurprise(context, time);
  for (const { at, from, angles } of bursts) {
    const share = (time - at) / burstSeconds;
    if (share <= 0 || share >= 1) {
      continue;
    }
    for (const angle of angles) {
      const side = Math.cos(angle) < 0 ? -1 : 1;
      const foot: Point = [from[0] + side * halfWidth, from[1] - 6];
      tracedLine(context, ray(foot, angle, share), {
        color: brand.pen,
        width: 3.6,
        alpha: 1 - share ** 2,
      });
    }
  }
};
