import type { Outline, Point } from "@repo/pen-billy/curves";
import { clamp, fullTurn, lerp } from "@repo/pen-billy/curves";
import { handwriting } from "@repo/pen-paper/handwriting";
import { inWave } from "@repo/pen-paper/strokes";
import { shareOf } from "@repo/pen-paper/timing";
import type { Span } from "@repo/pen-paper/timing";

import { sketch } from "../ink/sketch";
import type { SketchLine } from "../ink/sketch";
import { paintWriting } from "../ink/writing";
import { brand, materials } from "../palette";
import { cues } from "../story/cues";
import { lineOf } from "../story/todos";
import { onPaper, standing, wash } from "./paint";
import type { Paint } from "./paint";

const line = lineOf("umbrella");
const { sun, rain } = cues.umbrella;

const sunPlace: Point = [1384, line - 48];
const cloudPlace: Point = [1588, line - 56];
const pictureSize = 1.45;
const noteLine = line + 74;
const noteSize = 46;
const noteSeconds = 0.25;

const disc = Array.from({ length: 13 }, (_, index): Point => {
  const angle = (index / 12) * fullTurn;
  return [Math.cos(angle) * 25, Math.sin(angle) * 25];
});

const sunRays = 9;
const turnsPerSecond = 0.05;

const raysAt = (time: number): SketchLine[] =>
  Array.from({ length: sunRays }, (_, index) => {
    const angle = (index / sunRays + time * turnsPerSecond) * fullTurn;
    return {
      points: [35, 49].map((away): Point => [
        Math.cos(angle) * away,
        Math.sin(angle) * away,
      ]),
      straight: true,
      weight: 0.9,
    };
  });

const paintSun = (context: Paint, time: number) => {
  const share = shareOf(sun, time);
  onPaper(context, disc, clamp(share * 3));
  wash(context, disc, { color: materials.sun, share });
  sketch(
    context,
    { lines: [{ points: disc }, ...raysAt(time)], share, time },
    { color: brand.pen }
  );
};

const cloud: Outline = [
  [-56, 14],
  [-62, -6],
  [-42, -18],
  [-34, -36],
  [-8, -44],
  [16, -34],
  [38, -30],
  [54, -14],
  [60, 6],
  [48, 16],
  [0, 18],
];

const drops = [-42, -26, -10, 6, 22, 38];
const dropsPerSecond = 1.7;
const dropFall = 32;
const dropWidth = 3.1;
const slant = 8;

const dropsAt = (time: number) =>
  drops.map((x, index) => {
    const fallen = (time * dropsPerSecond + index * 0.38) % 1;
    const y = 24 + fallen * dropFall;
    return {
      alpha: clamp(fallen * 5) * clamp((1 - fallen) * 4),
      points: [
        [x - fallen * slant, y],
        [x - 3 - fallen * slant, y + 12],
      ] satisfies Outline,
    };
  });

const paintRainCloud = (context: Paint, time: number) => {
  const share = shareOf(rain, time);
  for (const { points, alpha } of dropsAt(time)) {
    sketch(
      context,
      { lines: [{ points, straight: true }], share, time },
      { color: brand.pen, width: dropWidth, alpha: alpha * share }
    );
  }
  onPaper(context, cloud, clamp(share * 3));
  wash(context, cloud, { color: materials.cloud, share });
  sketch(
    context,
    { lines: [{ points: cloud, closed: true }], share, time },
    { color: brand.pen }
  );
};

const noteBelow = (words: string, [x]: Point, { to }: Span) => {
  const at = { x: 0, y: noteLine, size: noteSize };
  const { width } = handwriting(words, at);
  return inWave(handwriting(words, { ...at, x: x - width / 2 }).lines, {
    from: to,
    to: to + noteSeconds,
    each: 0.1,
  });
};

const notes = [
  noteBelow("now", sunPlace, sun),
  noteBelow("5 pm", cloudPlace, rain),
];

const popsUpFrom = 0.7;

const appears = (span: Span, time: number) =>
  pictureSize * lerp(popsUpFrom, 1, shareOf(span, time));

export const paintForecast = (context: Paint, time: number) => {
  if (time > sun.from) {
    standing(context, { at: sunPlace, size: appears(sun, time) }, () =>
      paintSun(context, time)
    );
  }
  if (time > rain.from) {
    standing(context, { at: cloudPlace, size: appears(rain, time) }, () =>
      paintRainCloud(context, time)
    );
  }
  for (const strokes of notes) {
    paintWriting(context, { strokes, width: 3.4 }, { time });
  }
};
