import { during, shareOf } from "@repo/pen-paper/timing";

import { printRule, printWords } from "../ink/type";
import { cues } from "../story/cues";
import { closingLine, page } from "../story/format";
import { deck, headline } from "../story/headline";

const besideBilly = 720;
const headlineTops = [closingLine - 214, closingLine - 78] as const;

export const paintClosing = (
  context: CanvasRenderingContext2D,
  time: number
) => {
  const { headline: printed } = cues.closing;
  printRule(
    context,
    {
      left: page.margin,
      right: page.width - page.margin,
      y: closingLine,
      weight: 1.6,
    },
    shareOf(during(printed.from - 0.17, 0.5), time)
  );
  for (const [index, { sentence, span }] of headline.entries()) {
    printWords(context, sentence, {
      setting: {
        x: besideBilly,
        y: headlineTops[index],
        size: 138,
        weight: 440,
        tracking: -0.028,
      },
      span,
      time,
    });
  }
  printWords(context, deck.sentence, {
    setting: {
      x: besideBilly + 4,
      y: closingLine + 86,
      size: 56,
      italic: true,
    },
    span: deck.span,
    time,
  });
};
