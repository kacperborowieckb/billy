import { penLine } from "@repo/pen-paper/pen-line";
import { inWave, partOf } from "@repo/pen-paper/strokes";
import type { PenStroke } from "@repo/pen-paper/strokes";
import { during } from "@repo/pen-paper/timing";

import { checks, reminderStrokes } from "../actors/pencil";
import { paintWriting } from "../ink/writing";
import { brand } from "../palette";
import type { Paint } from "../pictures/paint";
import { skid, writes } from "../story/cues";
import { pulseAt } from "../story/pulse";
import { skidMark, todos } from "../story/todos";

const checkWidth = 9;
const reminderWidth = 5.4;
const strokeSeconds = 0.1;

const strokesOf = (index: number): PenStroke[] => {
  const span = writes[index];
  const { box, words } = todos[index];
  return [
    ...inWave([box], during(span.from, strokeSeconds)),
    ...inWave(words.lines, { ...span, each: strokeSeconds }),
  ];
};

const strokes = todos.map((_, index) => strokesOf(index));
const skidStroke = inWave([skidMark], skid);

export const paintList = (context: Paint, time: number) => {
  const pulse = pulseAt(time);
  for (const [index, { line }] of todos.entries()) {
    if (time < writes[index].from) {
      continue;
    }
    const riseAt = pulse?.line === line ? pulse.riseAt : undefined;
    paintWriting(context, { strokes: strokes[index] }, { time, riseAt });
    const { path, shareAt } = checks[index];
    const share = shareAt(time);
    if (share > 0) {
      penLine(context, partOf(path, share), {
        color: brand.accent,
        width: checkWidth,
        isKept: share >= 1,
      });
    }
  }
  paintWriting(context, { strokes: skidStroke }, { time });
  paintWriting(
    context,
    { strokes: reminderStrokes, color: brand.accent, width: reminderWidth },
    { time }
  );
};
