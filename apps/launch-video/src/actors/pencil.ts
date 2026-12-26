import { lerp } from "@repo/pen-billy/curves";
import type { Outline, Point } from "@repo/pen-billy/curves";
import { curved, inTurn, partOf } from "@repo/pen-paper/strokes";
import { easeInOut, shareOf } from "@repo/pen-paper/timing";
import type { Span } from "@repo/pen-paper/timing";

import { cues, marks } from "../story/cues";
import { reminder, todos } from "../story/todos";
import { homePlaces } from "./script";

export interface PencilMark extends Span {
  pointAt: (time: number) => Point;
}

interface PencilLine extends PencilMark {
  path: Outline;
  shareAt: (time: number) => number;
}

const pencilLine = (
  path: Outline,
  span: Span,
  eased: (share: number) => number
): PencilLine => {
  const shareAt = (time: number) => eased(shareOf(span, time));
  return {
    ...span,
    path,
    shareAt,
    pointAt: (time) => partOf(path, shareAt(time)).at(-1) as Point,
  };
};

const turnsAt = 0.3;

const checkShare = (share: number) =>
  share < turnsAt
    ? easeInOut(share / turnsAt) * turnsAt
    : lerp(turnsAt, 1, easeInOut((share - turnsAt) / (1 - turnsAt)));

export const checks: readonly PencilLine[] = todos.map(({ check }, index) =>
  pencilLine(check, marks[index], checkShare)
);

const loop = { width: 62, height: 61, up: 42 };
const loopPoints = 13;
const loopStarts = -2.2;
const loopTurn = Math.PI * 2.14;

const [chosen] = homePlaces;

export const choiceLoop = pencilLine(
  curved(
    Array.from({ length: loopPoints }, (_, index): Point => {
      const share = index / (loopPoints - 1);
      const angle = loopStarts + share * loopTurn;
      const grows = lerp(0.95, 1.08, share);
      return [
        chosen[0] + Math.cos(angle) * loop.width * grows,
        chosen[1] - loop.up + Math.sin(angle) * loop.height * grows,
      ];
    })
  ),
  cues.lake.choice,
  easeInOut
);

export const reminderStrokes = inTurn(reminder.lines, cues.umbrella.writes);

const reminderLines = reminderStrokes.map(({ points, ...span }) =>
  pencilLine(points, span, easeInOut)
);

const reminderMark: PencilMark = {
  ...cues.umbrella.writes,
  pointAt: (time) =>
    (
      reminderLines.find(({ to }) => time < to) ??
      (reminderLines.at(-1) as PencilLine)
    ).pointAt(time),
};

export const pencilMarks: readonly PencilMark[] = [
  choiceLoop,
  reminderMark,
  ...checks,
];
