import type { Outline, Point } from "@repo/pen-billy/curves";
import { clamp, fullTurn, lerp } from "@repo/pen-billy/curves";
import { callHangsUp, callPicksUp } from "@repo/pen-billy/errands";
import { cordEndOf } from "@repo/pen-billy/tools";
import { handwriting } from "@repo/pen-paper/handwriting";
import { inWave } from "@repo/pen-paper/strokes";
import { shareOf } from "@repo/pen-paper/timing";

import { billyAt, filmLook, onPage } from "../actors/performance";
import { taskPlaces } from "../actors/script";
import { sketch } from "../ink/sketch";
import type { SketchLine } from "../ink/sketch";
import { paintWriting } from "../ink/writing";
import { brand, materials } from "../palette";
import { cues } from "../story/cues";
import {
  besideBilly,
  flat,
  onPaper,
  pictureScale,
  standing,
  wash,
} from "./paint";
import type { Paint } from "./paint";

const phoneAt: Point = [316, 0];
const phoneSize = 1.12;
const rings = 2;

const around = ([x, y]: Point, size: number): Outline =>
  Array.from({ length: 13 }, (_, index): Point => {
    const angle = (index / 12) * fullTurn;
    return [x + Math.cos(angle) * size, y + Math.sin(angle) * size];
  });

const body: Outline = [
  [-98, 0],
  [-76, -78],
  [-44, -98],
  [44, -98],
  [76, -78],
  [98, 0],
  [-98, 0],
];

const receiver: Outline = [
  [-124, -106],
  [-120, -134],
  [-84, -148],
  [0, -152],
  [84, -148],
  [120, -134],
  [124, -106],
  [92, -100],
  [76, -120],
  [0, -124],
  [-76, -120],
  [-92, -100],
];

const cradle = [-40, 40].map((x): SketchLine => ({
  points: [
    [x - 12, -116],
    [x - 8, -98],
    [x + 8, -98],
    [x + 12, -116],
  ],
  straight: true,
}));

const bodyLines: readonly SketchLine[] = [
  { points: body, straight: true },
  { points: around([0, -46], 31) },
  { points: around([0, -46], 11), weight: 0.8 },
  ...cradle,
];

const noteStrokes = inWave(
  handwriting("Fri 9:00", {
    x: taskPlaces.call.x + 214,
    y: taskPlaces.call.line - 158,
    size: 56,
  }).lines,
  { ...cues.call.note, each: 0.17 }
);

const { talks } = cues.call;
const picksUp = talks + callPicksUp;
const hangsUp = talks + callHangsUp;

const ringing = (time: number) => {
  const share = shareOf({ from: cues.call.phone.from, to: picksUp }, time);
  return share < 1 ? Math.abs(Math.sin(share * Math.PI * rings)) : 0;
};

const paintReceiver = (context: Paint, time: number, shown: number) => {
  const shake = ringing(time);
  standing(
    context,
    { at: [0, -shake * 10], turn: Math.sin(time * 58) * 0.05 * shake },
    () => {
      onPaper(context, receiver, clamp(shown * 3));
      sketch(
        context,
        { lines: [{ points: receiver, closed: true }], share: shown, time },
        { color: brand.pen }
      );
    }
  );
};

const cordCoils = 9;
const cordPoints = cordCoils * 8;

const cordAt = (time: number): Outline => {
  const billy = billyAt(time);
  const from = onPage(billy, cordEndOf(billy.figure, filmLook));
  const { x, line } = taskPlaces.call;
  const to: Point = [
    x + (phoneAt[0] - 84 * phoneSize) * pictureScale,
    line - 22 * pictureScale,
  ];
  return Array.from({ length: cordPoints + 1 }, (_, index): Point => {
    const share = index / cordPoints;
    const turn = share * cordCoils * fullTurn;
    const fades = Math.min(1, share * 8, (1 - share) * 8);
    return [
      lerp(from[0], to[0], share) + Math.sin(turn) * 7 * fades,
      lerp(from[1], to[1], share) +
        Math.sin(share * Math.PI) * 46 +
        Math.cos(turn) * 7 * fades,
    ];
  });
};

export const paintCord = (context: Paint, time: number) => {
  if (time >= picksUp && time < hangsUp) {
    sketch(
      context,
      { lines: [{ points: cordAt(time), weight: 0.72 }], share: 1, time },
      { color: brand.pen }
    );
  }
};

export const paintPhone = (context: Paint, time: number) => {
  const share = shareOf(cues.call.phone, time);
  if (share <= 0) {
    return;
  }
  besideBilly(context, "call", () => {
    standing(context, { at: phoneAt, size: phoneSize }, () => {
      onPaper(context, flat(body), clamp(share * 3));
      wash(context, flat(body), {
        color: materials.phone,
        share: clamp(share * 2 - 1),
      });
      sketch(context, { lines: bodyLines, share, time }, { color: brand.pen });
      if (time < picksUp || time >= hangsUp) {
        paintReceiver(context, time, share);
      }
    });
  });
  paintWriting(context, { strokes: noteStrokes, width: 3.6 }, { time });
};
