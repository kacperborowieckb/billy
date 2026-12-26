import type { Span } from "@repo/pen-paper/timing";

import { cues } from "./story/cues";
import { closingLine, filmSeconds, page, screen } from "./story/format";
import { lineAt, lineOf, taskNames } from "./story/todos";
import type { TaskName } from "./story/todos";

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

interface Key extends Camera {
  at: number;
}

const middle = page.width / 2;
const column = { x: 836, zoom: 1.18 };
const closer = { x: 984, zoom: 1.28 };
const highest = 446;
const looksAhead = 16;

const aboveLine: Record<TaskName, number> = {
  call: 0,
  lake: 104,
  umbrella: 152,
};

const beside = (task: TaskName, shot = column): Camera => ({
  ...shot,
  y: Math.max(highest, lineOf(task) - aboveLine[task]),
});

const stays = (shot: Camera, { from, to }: Span): Key[] => [
  { at: from, ...shot },
  { at: to, ...shot },
];

const { interruption, call, lake, umbrella, sweep, closing } = cues;
const settles = 0.5;
const leadsLeap = 0.2;

const keys: readonly Key[] = [
  { at: 0, x: middle, y: 512, zoom: 1.07 },
  { at: 1, x: middle, y: 515, zoom: 1.075 },
  { at: 3.1, x: 856, y: 556, zoom: 1.16 },
  ...stays(
    { x: 868, y: 582, zoom: 1.27 },
    { from: interruption.comes + settles, to: interruption.goes }
  ),
  ...stays(beside("call"), {
    from: call.comes + settles,
    to: lake.lands - settles,
  }),
  ...stays(beside("lake"), {
    from: lake.crosses.to,
    to: umbrella.crosses.from - leadsLeap,
  }),
  ...stays(beside("umbrella", closer), {
    from: umbrella.crosses.to + leadsLeap,
    to: umbrella.returns.from - leadsLeap / 2,
  }),
  { at: umbrella.returns.to + leadsLeap / 2, ...beside("umbrella") },
  ...sweep.map((at, index) => ({
    at,
    ...column,
    y: lineAt(taskNames.length + index) + looksAhead,
  })),
  { at: closing.lands + 0.35, x: middle, y: closingLine - 236, zoom: 1.16 },
  { at: filmSeconds, x: middle, y: closingLine - 232, zoom: 1.19 },
];

const slopeBetween = (channel: keyof Camera, index: number) => {
  const from = keys[index];
  const to = keys[index + 1];
  return from && to ? (to[channel] - from[channel]) / (to.at - from.at) : 0;
};

const slopeAt = (channel: keyof Camera, index: number) => {
  const before = slopeBetween(channel, index - 1);
  const after = slopeBetween(channel, index);
  return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
};

const through = (channel: keyof Camera, index: number, time: number) => {
  const from = keys[index];
  const to = keys[index + 1];
  if (!to) {
    return from[channel];
  }
  const seconds = to.at - from.at;
  const share = (time - from.at) / seconds;
  const rest = 1 - share;
  return (
    from[channel] * rest ** 2 * (1 + 2 * share) +
    to[channel] * share ** 2 * (3 - 2 * share) +
    slopeAt(channel, index) * seconds * share * rest ** 2 -
    slopeAt(channel, index + 1) * seconds * share ** 2 * rest
  );
};

export const cameraAt = (time: number): Camera => {
  const index = Math.max(
    0,
    keys.findLastIndex(({ at }) => at <= time)
  );
  return {
    x: through("x", index, time),
    y: through("y", index, time),
    zoom: through("zoom", index, time),
  };
};

export const lookThrough = (
  context: CanvasRenderingContext2D,
  { x, y, zoom }: Camera,
  density: number
) => {
  context.setTransform(density, 0, 0, density, 0, 0);
  context.translate(screen.width / 2, screen.height / 2);
  context.scale(zoom, zoom);
  context.translate(-x, -y);
};
