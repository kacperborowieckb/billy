import { lerp } from "@repo/pen-billy/curves";
import type { Point } from "@repo/pen-billy/curves";
import { standingPoint } from "@repo/pen-billy/figure";
import { billyLook } from "@repo/pen-billy/look";
import type { Look } from "@repo/pen-billy/look";
import { Rig } from "@repo/pen-billy/rig";
import type { Figure } from "@repo/pen-billy/rig";
import { pencilTipOf } from "@repo/pen-billy/tools";
import { figureUnits } from "@repo/pen-billy/view";
import type { Span } from "@repo/pen-paper/timing";

import {
  drawingsPerSecond,
  filmSeconds,
  framesPerSecond,
} from "../story/format";
import {
  billyScale,
  facingAt,
  isSeenAt,
  placeOf,
  runOf,
  spinAt,
} from "./entrances";
import type { Visit } from "./entrances";
import { pencilMarks } from "./pencil";
import { beatAt, visitAt } from "./script";

export const filmLook: Look = {
  ...billyLook,
  movement: { ...billyLook.movement, speed: 1 },
};

export interface Appearance {
  figure: Figure;
  place: Point;
  visit: Visit;
  isSeen: boolean;
  facing: number;
  spin: number;
}

type Whereabouts = Omit<Appearance, "figure">;

const whereaboutsAt = (time: number): Whereabouts => {
  const visit = visitAt(time);
  return {
    visit,
    place: placeOf(visit, time),
    isSeen: isSeenAt(visit, time),
    facing: facingAt(visit, time),
    spin: spinAt(visit, time),
  };
};

export const onPage = (
  { place, facing }: Pick<Appearance, "place" | "facing">,
  [x, y]: Point
): Point => [
  place[0] + (x - standingPoint.x) * billyScale * facing,
  place[1] + (y - standingPoint.y) * billyScale,
];

const reachSeconds = 1 / drawingsPerSecond;
const corrections = 3;

const awayFrom = ({ from, to }: Span, time: number) =>
  Math.max(from - time, time - to, 0);

const nearestMark = (time: number) =>
  pencilMarks.toSorted(
    (one, other) => awayFrom(one, time) - awayFrom(other, time)
  )[0];

const withPencilOnMark = (
  figure: Figure,
  whereabouts: Whereabouts,
  time: number
): Figure => {
  const mark = nearestMark(time);
  if (awayFrom(mark, time) >= reachSeconds) {
    return figure;
  }
  const target = mark.pointAt(time);
  const weight = 1 - awayFrom(mark, time) / reachSeconds;
  const pose = { ...figure.pose };
  for (let round = 0; round < corrections; round += 1) {
    const [x, y] = onPage(
      whereabouts,
      pencilTipOf({ ...figure, pose }, filmLook)
    );
    pose.rightX += (target[0] - x) / (billyScale * whereabouts.facing);
    pose.rightY += (target[1] - y) / billyScale;
  }
  return {
    ...figure,
    pose: {
      ...pose,
      rightX: lerp(figure.pose.rightX, pose.rightX, weight),
      rightY: lerp(figure.pose.rightY, pose.rightY, weight),
    },
  };
};

const bodyWidth = figureUnits * billyScale;
const step = 1 / framesPerSecond;

const moveLegs = (rig: Rig, time: number) => {
  const visit = visitAt(time);
  if (runOf(visit, time)) {
    const [x] = placeOf(visit, time);
    const [before] = placeOf(visit, time - step);
    rig.walk(Math.abs(x - before) / bodyWidth);
  } else if (runOf(visit, time - step)) {
    rig.settle();
  }
};

const perform = (): Appearance[] => {
  const rig = new Rig(filmLook, "idle", 3);
  let beat = beatAt(0);
  return Array.from(
    { length: Math.ceil(filmSeconds * framesPerSecond) + 1 },
    (_, frame) => {
      const time = frame * step;
      const next = beatAt(time);
      if (next !== beat) {
        beat = next;
        rig.restart(beat.mood);
      }
      moveLegs(rig, time);
      rig.advance(step);
      const whereabouts = whereaboutsAt(time);
      const { figure } = rig;
      const still = { ...figure, pose: { ...figure.pose } };
      return {
        ...whereabouts,
        figure: withPencilOnMark(still, whereabouts, time),
      };
    }
  );
};

let performance: Appearance[] | undefined;

export const billyAt = (time: number): Appearance => {
  performance ??= perform();
  const frame = Math.max(0, Math.round(time * framesPerSecond));
  return performance[Math.min(frame, performance.length - 1)];
};
