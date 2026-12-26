import { popAir } from "@repo/pen-billy/errands";
import { during } from "@repo/pen-paper/timing";
import type { Span } from "@repo/pen-paper/timing";

import { onDrawing } from "./drawings";
import { taskNames, todos } from "./todos";

const at = onDrawing;
const popsToLandAt = (lands: number) => at(lands - popAir);

const runSeconds = at(0.83);
const runsFrom = (from: number) => during(at(from), runSeconds);
const checksFrom = (from: number) => during(at(from), at(0.33));
const leapsFrom = (from: number) => during(at(from), at(0.5));

const secondsPerLine = 1;
const slowTicks = [0.58, 0.5, 0.42, 0.33];
const quickTick = 0.25;
const sweepStarts = 19.08;

const waitedFor = (ticks: number) =>
  slowTicks.slice(0, ticks).reduce((sum, tick) => sum + tick, 0) +
  Math.max(0, ticks - slowTicks.length) * quickTick;

const sweep = todos
  .slice(taskNames.length)
  .map((_, index) => at(sweepStarts + waitedFor(index)));

export const cues = {
  interruption: { comes: 3.25, reads: 3.75, goes: 4.5 },
  call: {
    comes: popsToLandAt(5.25),
    phone: during(at(5.17), 0.3),
    talks: at(5.42),
    note: during(6.25, 0.6),
    returns: runsFrom(7.17),
    checks: checksFrom(8.25),
  },
  lake: {
    lands: 9,
    crosses: runsFrom(9.08),
    homes: [
      during(at(10.92), 0.25),
      during(at(10.42), 0.25),
      during(at(9.92), 0.25),
    ],
    searches: 10,
    refuses: [during(10.75, 0.25), during(10.25, 0.25)],
    choice: during(at(11.58), 0.42),
    returns: runsFrom(12.42),
    checks: checksFrom(13.5),
  },
  umbrella: {
    crosses: leapsFrom(13.92),
    looks: at(14.5),
    sun: during(at(14.75), 0.33),
    rain: during(at(15.5), 0.33),
    turnsBack: at(16.42),
    writes: { from: at(16.58), to: at(17.75) },
    returns: leapsFrom(17.83),
    checks: checksFrom(18.5),
  },
  sweep,
  closing: {
    lands: at(23.42),
    headline: during(at(23.42), 1),
    waves: at(23.92),
    deck: during(at(24.42), 0.58),
    star: at(26.08),
  },
} as const;

export const marks: readonly Span[] = [
  ...taskNames.map((name) => cues[name].checks),
  ...sweep.map((lands, index) =>
    during(lands, index < slowTicks.length ? quickTick : at(0.08))
  ),
];

const leadsBy = 0.83;

export const writes: readonly Span[] = todos.map((_, index) =>
  index < taskNames.length
    ? during(0.25 + index * secondsPerLine, secondsPerLine)
    : during(at(marks[index].from - leadsBy), 0.42)
);

export const skid = during(cues.interruption.comes, 0.17);
