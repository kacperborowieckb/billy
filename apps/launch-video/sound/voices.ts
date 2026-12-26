import { clip, cutTo, pitched, takesOf } from "./clips";
import type { Happening, Kind } from "./happenings";
import { later, onBeats, together } from "./voice";
import type { Voice } from "./voice";

const writings = takesOf("write", 5);
const shortStrokes = takesOf("stroke-short", 4);
const longStrokes = takesOf("stroke-long", 4);
const drawings = takesOf("draw", 3);
const pages = takesOf("page", 4);
const paws = takesOf("paw", 6);
const pats = takesOf("pat", 3);
const books = takesOf("book", 2);
const teeth = takesOf("teeth", 5);
const drips = takesOf("drip", 6);
const clicks = takesOf("pen-click", 3);

const writes =
  (gain: number): Voice =>
  ({ seconds, turn }) => [{ samples: cutTo(writings(turn), seconds), gain }];

const takes =
  (take: (turn: number) => Float32Array, gain: number): Voice =>
  ({ turn }) => [{ samples: take(turn), gain }];

const turnsAt = 0.34;

const twoStrokes =
  (gain: number): Voice =>
  ({ seconds, turn }) => [
    { samples: cutTo(shortStrokes(turn), seconds), gain: gain * 0.7 },
    { samples: longStrokes(turn), gain, after: seconds * turnsAt },
  ];

const swipe: Voice = () => [{ samples: clip("swipe-1"), gain: 0.9 }];

export const voices: Record<Kind, Voice> = {
  line: writes(0.66),
  skid: swipe,
  burst: together(
    ({ turn }) => [
      { samples: clip(turn === 0 ? "big-page" : "page-3"), gain: 0.8 },
    ],
    takes(pats, 0.5)
  ),
  land: takes(books, 0.8),
  duck: takes(pages, 0.55),
  run: onBeats((beat) => ({
    samples: paws(beat),
    gain: beat % 2 === 0 ? 0.36 : 0.26,
  })),
  hop: ({ seconds }: Happening) => [
    { samples: cutTo(pages(1), seconds + 0.1), gain: 0.16 },
  ],
  touchDown: takes(pats, 0.6),
  leap: ({ seconds }) => [
    {
      samples: cutTo(pitched(clip("big-page"), 1.25), seconds + 0.05),
      gain: 0.6,
    },
  ],
  ring: ({ seconds }) => [
    { samples: cutTo(clip("old-ring"), seconds), gain: 0.4 },
  ],
  pickUp: () => [{ samples: clip("pick-up"), gain: 0.7 }],
  talk: onBeats((beat) => ({
    samples: teeth(beat),
    gain: beat % 3 === 2 ? 0.5 : 0.85,
  })),
  hangUp: () => [{ samples: clip("hang-up"), gain: 0.6 }],
  note: writes(0.45),
  home: ({ turn }) => [{ samples: drawings(turn), gain: 0.55 }],
  refuse: together(twoStrokes(0.8), takes(pats, 0.3)),
  choose: ({ seconds }) => [
    { samples: cutTo(clip("circle"), seconds + 0.05), gain: 0.8 },
  ],
  telescope: onBeats((beat) => ({
    samples: pitched(clicks(beat), 1 + beat * 0.12),
    gain: 0.7,
  })),
  sun: ({ turn }) => [{ samples: drawings(turn), gain: 0.5 }],
  rain: onBeats((beat, { beats }) => ({
    samples: drips(beat),
    gain: 0.22 * (1 - (beat / beats.length) * 0.7),
  })),
  letter: ({ turn }) => [
    {
      samples: turn % 2 === 0 ? shortStrokes(turn) : longStrokes(turn),
      gain: 0.5,
    },
  ],
  check: twoStrokes(1),
  quickCheck: twoStrokes(0.8),
  word: takes(books, 0.9),
  smallWord: takes(pats, 0.35),
  jump: () => [{ samples: clip("page-2"), gain: 0.4 }],
  star: together(
    takes(books, 0.7),
    later(0.02, () => [{ samples: clip("cymbal"), gain: 0.22 }])
  ),
};
