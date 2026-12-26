import { jumpBegins, jumpEnds } from "@repo/pen-billy/acts";
import { clamp } from "@repo/pen-billy/curves";
import { callHangsUp, callPicksUp } from "@repo/pen-billy/errands";
import { during } from "@repo/pen-paper/timing";
import type { Span } from "@repo/pen-paper/timing";

import { duckSeconds, landsAt, legsOf } from "../src/actors/entrances";
import { reminderStrokes } from "../src/actors/pencil";
import { besideHeadline, visits } from "../src/actors/script";
import { cues, marks, skid, writes } from "../src/story/cues";
import { page } from "../src/story/format";
import { deck, headline, startsOfWords } from "../src/story/headline";
import { taskNames, todos } from "../src/story/todos";

export interface Happening {
  at: number;
  seconds: number;
  pan: number;
  turn: number;
  isLast: boolean;
  beats: readonly number[];
}

export const kinds = [
  "line",
  "skid",
  "burst",
  "land",
  "duck",
  "run",
  "hop",
  "touchDown",
  "leap",
  "ring",
  "pickUp",
  "talk",
  "hangUp",
  "note",
  "home",
  "refuse",
  "choose",
  "telescope",
  "sun",
  "rain",
  "letter",
  "check",
  "quickCheck",
  "word",
  "smallWord",
  "jump",
  "star",
] as const;

export type Kind = (typeof kinds)[number];

interface Moment extends Span {
  x?: number;
  beats?: number;
}

const panOf = (x: number) => clamp((x / page.width - 0.5) * 0.9, -0.5, 0.5);

const inOrder = (moments: readonly Moment[]): Happening[] =>
  moments.map(({ from, to, x = page.width / 2, beats = 1 }, turn) => ({
    at: from,
    seconds: to - from,
    pan: panOf(x),
    turn,
    isLast: turn === moments.length - 1,
    beats: Array.from(
      { length: beats },
      (_, beat) => ((to - from) * beat) / beats
    ),
  }));

const moment = (at: number, x?: number): Moment => ({ from: at, to: at, x });

const legs = visits.flatMap(legsOf);
const runs = legs.filter(({ step }) => step.kind === "run");
const hops = legs.filter(({ step }) => step.kind === "hop");
const leaps = legs.filter(({ step }) => step.kind === "leap");
const pawsPerSecond = 12;
const syllablesPerSecond = 7;
const dripsPerSecond = 11;
const rainSeconds = 1.4;

const wordsX = 620;
const boxX = 390;
const pictureX = 1420;

const { call, lake, umbrella, closing } = cues;
const picksUp = call.talks + callPicksUp;
const hangsUp = call.talks + callHangsUp;
const talk = { from: picksUp + 0.18, to: hangsUp - 0.15 };

const beatsIn = ({ from, to }: Span, perSecond: number) =>
  Math.round((to - from) * perSecond);

const moments: Record<Kind, readonly Moment[]> = {
  line: writes.map((span, index) => ({
    ...span,
    x: wordsX,
    beats: todos[index].words.lines.length,
  })),
  skid: [{ ...skid, x: wordsX }],
  burst: visits.map(({ comes, x }) => moment(comes, x)),
  land: [
    ...visits.map((visit) => moment(landsAt(visit), visit.x)),
    ...leaps.map(({ step }) => moment(step.lands, step.x)),
  ],
  duck: visits
    .filter(({ goes }) => goes < closing.lands)
    .map(({ goes, x }) => ({ ...during(goes, duckSeconds), x })),
  run: runs.map(({ step, span }) => ({
    ...span,
    x: step.x,
    beats: beatsIn(span, pawsPerSecond),
  })),
  hop: hops.map(({ step, span }) => ({ ...span, x: step.x })),
  touchDown: hops.map(({ step }) => moment(step.lands, step.x)),
  leap: leaps.map(({ step, span }) => ({ ...span, x: step.x })),
  ring: [{ from: call.phone.from, to: picksUp, x: pictureX }],
  pickUp: [moment(picksUp, pictureX)],
  talk: [{ ...talk, x: 1130, beats: beatsIn(talk, syllablesPerSecond) }],
  hangUp: [moment(hangsUp, pictureX)],
  note: [{ ...call.note, x: pictureX, beats: 7 }],
  home: lake.homes
    .toSorted((one, other) => one.from - other.from)
    .map((span) => ({ ...span, x: pictureX })),
  refuse: lake.refuses
    .toSorted((one, other) => one.from - other.from)
    .map((span) => ({ ...span, x: pictureX })),
  choose: [{ ...lake.choice, x: pictureX }],
  telescope: [{ ...during(umbrella.looks, 0.21), x: 1130, beats: 3 }],
  sun: [{ ...umbrella.sun, x: pictureX }],
  rain: [
    {
      ...during(umbrella.rain.from, rainSeconds),
      x: pictureX,
      beats: Math.round(rainSeconds * dripsPerSecond),
    },
  ],
  letter: reminderStrokes.map(({ points: [[x]], from, to }) => ({
    from,
    to,
    x,
  })),
  check: marks.slice(0, taskNames.length).map((span) => ({ ...span, x: boxX })),
  quickCheck: marks
    .slice(taskNames.length)
    .map((span) => ({ ...span, x: boxX })),
  word: headline
    .flatMap(({ sentence, span }) => startsOfWords(sentence, span))
    .map((at) => moment(at)),
  smallWord: startsOfWords(deck.sentence, deck.span).map((at) => moment(at)),
  jump: [moment(closing.star + jumpBegins, besideHeadline)],
  star: [moment(closing.star + jumpEnds, besideHeadline)],
};

export const happenings = Object.fromEntries(
  kinds.map((kind) => [kind, inOrder(moments[kind])])
) as Record<Kind, Happening[]>;
