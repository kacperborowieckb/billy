import type { Outline, Point } from "@repo/pen-billy/curves";
import { clamp, lerp } from "@repo/pen-billy/curves";
import { penLine } from "@repo/pen-paper/pen-line";
import { partOf } from "@repo/pen-paper/strokes";
import { easeInOut, shareOf } from "@repo/pen-paper/timing";
import type { Span } from "@repo/pen-paper/timing";

import { choiceLoop } from "../actors/pencil";
import { homePlaces } from "../actors/script";
import { sketch } from "../ink/sketch";
import type { SketchLine } from "../ink/sketch";
import { brand, materials } from "../palette";
import { cues } from "../story/cues";
import { flat, onPaper, rectangle, standing, wash } from "./paint";
import type { Paint } from "./paint";

interface Home {
  walls: Outline;
  roof?: Outline;
  details: readonly SketchLine[];
}

const straight = (points: Outline, weight = 0.85): SketchLine => ({
  points,
  weight,
  straight: true,
});

const cabin: Home = {
  walls: rectangle([-29, -40], [29, 0]),
  roof: [
    [-39, -38],
    [0, -74],
    [39, -38],
    [-39, -38],
  ],
  details: [
    straight(rectangle([5, -25], [19, 0])),
    straight(rectangle([-20, -28], [-5, -14])),
  ],
};

const tent: Home = {
  walls: [
    [-44, 0],
    [2, -62],
    [44, 0],
    [-44, 0],
  ],
  details: [
    straight([
      [2, -62],
      [-9, 0],
    ]),
    straight([
      [2, -62],
      [13, 0],
    ]),
    straight([
      [2, -62],
      [-3, -73],
    ]),
    straight(rectangle([-27, -17], [-15, -6]), 0.7),
  ],
};

const floors = [-86, -64, -42] as const;
const windows = [-17, 2] as const;

const hotel: Home = {
  walls: rectangle([-26, -102], [26, 0]),
  details: [
    ...floors.flatMap((top) =>
      windows.map((left) =>
        straight(rectangle([left, top], [left + 13, top + 13]), 0.65)
      )
    ),
    straight(rectangle([-8, -20], [8, 0])),
  ],
};

const homes = [cabin, tent, hotel] as const;
const homeSize = 1.25;

const paintHome = (
  context: Paint,
  { walls, roof, details }: Home,
  { share, chosen, time }: { share: number; chosen: number; time: number }
) => {
  const areas = roof ? [walls, roof] : [walls];
  for (const area of areas) {
    onPaper(context, flat(area), clamp(share * 3));
  }
  if (roof) {
    wash(context, flat(roof), { color: materials.roof, share: chosen });
  }
  sketch(
    context,
    {
      lines: [...areas.map((area) => straight(area, 1)), ...details],
      share,
      time,
    },
    { color: brand.pen }
  );
};

const waveAt = (
  { from, to, y }: { from: number; to: number; y: number },
  time: number
): Outline =>
  Array.from({ length: 15 }, (_, index): Point => {
    const x = lerp(from, to, index / 14);
    return [x, y + Math.sin(x * 0.2 + time * 2.4 + y) * 2.4];
  });

const paintLake = (
  context: Paint,
  { share, chosen, time }: { share: number; chosen: number; time: number }
) => {
  const lines = [
    { points: waveAt({ from: -40, to: 42, y: 9 }, time) },
    { points: waveAt({ from: -24, to: 30, y: 19 }, time) },
  ];
  if (chosen > 0) {
    sketch(
      context,
      { lines, share: chosen, time },
      { color: materials.water, width: 9, alpha: 0.55 }
    );
  }
  sketch(context, { lines, share, time }, { color: brand.pen, width: 3.4 });
};

const colorsAfter = 0.3;
const { homes: appears, choice, refuses } = cues.lake;
const colors: Span = { from: choice.to, to: choice.to + colorsAfter };

export const paintHomes = (context: Paint, time: number) => {
  const chosen = shareOf(colors, time);
  for (const [index, home] of homes.entries()) {
    const share = shareOf(appears[index], time);
    if (share > 0) {
      standing(context, { at: homePlaces[index], size: homeSize }, () => {
        paintHome(context, home, { share, chosen, time });
        if (home === cabin) {
          paintLake(context, { share, chosen, time });
        }
      });
    }
  }
};

const redWidth = 7;
const crossMiddle = -40;
const crossStrokes: readonly Outline[] = [
  [
    [-34, crossMiddle - 34],
    [-3, crossMiddle + 2],
    [32, crossMiddle + 36],
  ],
  [
    [35, crossMiddle - 32],
    [2, crossMiddle - 1],
    [-33, crossMiddle + 35],
  ],
];

const redLine = (context: Paint, path: Outline, share: number) => {
  if (share > 0) {
    penLine(context, partOf(path, share), {
      color: brand.accent,
      width: redWidth,
      isKept: share >= 1,
    });
  }
};

export const paintChoice = (context: Paint, time: number) => {
  for (const [index, span] of refuses.entries()) {
    const share = shareOf(span, time) * crossStrokes.length;
    standing(context, { at: homePlaces[index + 1], size: homeSize }, () => {
      for (const [order, stroke] of crossStrokes.entries()) {
        redLine(context, stroke, easeInOut(share - order));
      }
    });
  }
  redLine(context, choiceLoop.path, choiceLoop.shareAt(time));
};
