import type { Mood } from "@repo/pen-billy/acts";
import { lerp } from "@repo/pen-billy/curves";
import type { Point } from "@repo/pen-billy/curves";
import { dropAir, popAir } from "@repo/pen-billy/errands";
import type { Span } from "@repo/pen-paper/timing";

import { cues } from "../story/cues";
import { onDrawing } from "../story/drawings";
import { closingLine, filmSeconds } from "../story/format";
import {
  boxLeft,
  endOfReminder,
  endOfWords,
  lineAt,
  lineOf,
  taskNames,
} from "../story/todos";
import type { TaskName } from "../story/todos";
import type { Hop, Leap, Run, Step, Visit } from "./entrances";

interface Beat {
  at: number;
  mood: Mood;
}

const besideWords = 1130;
const reachesFirstLetter = 1047;
const besideReminder = endOfReminder + 110;
const besideBox = 214;
export const besideHeadline = 430;

export const taskPlaces: Record<TaskName, { x: number; line: number }> = {
  call: { x: besideWords, line: lineOf("call") },
  lake: { x: besideWords, line: lineOf("lake") },
  umbrella: { x: reachesFirstLetter, line: lineOf("umbrella") },
};

export const homePlaces = [184, 311, 414].map((away): Point => [
  besideWords + away,
  lineOf("lake"),
]);

const dropToLake: Hop = {
  kind: "hop",
  x: besideBox,
  line: lineOf("lake"),
  lands: cues.lake.lands,
  seconds: dropAir,
  height: 24,
};

const runTo = (x: number, task: TaskName, { from, to }: Span): Run => ({
  kind: "run",
  x,
  line: lineOf(task),
  lands: to,
  seconds: to - from,
  over: { left: boxLeft, right: endOfWords(task) },
});

const leapToUmbrella = (
  x: number,
  { from, to }: Span,
  { height, turns }: Pick<Leap, "height" | "turns">
): Leap => ({
  kind: "leap",
  x,
  line: lineOf("umbrella"),
  lands: to,
  seconds: to - from,
  height,
  turns,
});

const asideHops = 3;
const asideSeconds = 0.17;

const alongReminder = Array.from({ length: asideHops }, (_, index): Hop => {
  const { from, to } = cues.umbrella.writes;
  const share = (index + 1) / asideHops;
  return {
    kind: "hop",
    x: lerp(reachesFirstLetter, besideReminder, share),
    line: lineOf("umbrella"),
    lands: onDrawing(lerp(from, to, share)),
    seconds: asideSeconds,
    height: 9,
  };
});

const quickSeconds = 0.17;
const slowSeconds = 0.25;

const sweepSteps: readonly Step[] = cues.sweep.map((lands, index) => {
  const isSlow = lands - (cues.sweep[index - 1] ?? 0) > slowSeconds;
  return {
    kind: "hop",
    lands,
    x: besideBox,
    line: lineAt(taskNames.length + index),
    seconds: isSlow ? slowSeconds : quickSeconds,
    height: isSlow ? 46 : 18,
  };
});

export const interruption: Visit = {
  x: besideWords - 20,
  line: lineOf("umbrella"),
  ...cues.interruption,
};

export const work: Visit = {
  ...taskPlaces.call,
  comes: cues.call.comes,
  goes: filmSeconds + 1,
  looksBack: [{ from: cues.umbrella.turnsBack, to: cues.umbrella.returns.to }],
  steps: [
    runTo(besideBox, "call", cues.call.returns),
    dropToLake,
    runTo(taskPlaces.lake.x, "lake", cues.lake.crosses),
    runTo(besideBox, "lake", cues.lake.returns),
    leapToUmbrella(taskPlaces.umbrella.x, cues.umbrella.crosses, {
      height: 190,
      turns: 1,
    }),
    ...alongReminder,
    leapToUmbrella(besideBox, cues.umbrella.returns, {
      height: 170,
      turns: 0,
    }),
    ...sweepSteps,
    {
      kind: "hop",
      lands: cues.closing.lands,
      x: besideHeadline,
      line: closingLine,
      seconds: 0.5,
      height: 40,
    },
  ],
};

export const visits: readonly Visit[] = [interruption, work];

const takesPencilBefore = 0.08;

const checking = (task: "call" | "lake"): readonly Beat[] => [
  { at: cues[task].returns.from, mood: "idle" },
  { at: cues[task].returns.to - takesPencilBefore, mood: "mark" },
];

const beats: readonly Beat[] = [
  { at: 0, mood: "idle" },
  { at: interruption.comes, mood: "pop" },
  { at: cues.interruption.reads, mood: "read" },
  { at: interruption.goes, mood: "duck" },
  { at: work.comes, mood: "pop" },
  { at: cues.call.talks, mood: "call" },
  ...checking("call"),
  { at: cues.lake.lands - dropAir, mood: "drop" },
  { at: cues.lake.searches, mood: "search" },
  { at: cues.lake.choice.from - takesPencilBefore, mood: "mark" },
  ...checking("lake"),
  { at: cues.umbrella.crosses.to - popAir, mood: "pop" },
  { at: cues.umbrella.looks, mood: "spy" },
  { at: cues.umbrella.turnsBack - takesPencilBefore, mood: "write" },
  { at: cues.umbrella.returns.to - popAir, mood: "pop" },
  { at: cues.umbrella.returns.to - takesPencilBefore, mood: "mark" },
  { at: cues.umbrella.checks.to, mood: "tick" },
  ...cues.sweep.map((at): Beat => ({ at, mood: "tick" })),
  { at: cues.closing.lands - popAir, mood: "pop" },
  { at: cues.closing.waves, mood: "hello" },
  { at: cues.closing.star, mood: "proud" },
];

const tiny = 1e-6;

export const beatAt = (time: number) =>
  beats.findLast(({ at }) => at <= time + tiny) ?? beats[0];

export const visitAt = (time: number) =>
  visits.findLast(({ comes }) => comes <= time + tiny) ?? visits[0];
