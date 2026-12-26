import { easeInOut } from "@repo/pen-paper/timing";
import type { Span } from "@repo/pen-paper/timing";

import { brand } from "../palette";
import { drawingsPerSecond } from "../story/format";
import { startsOfWords } from "../story/headline";

type Paint = CanvasRenderingContext2D;

export const typeface = "Newsreader Variable";

export interface Setting {
  x: number;
  y: number;
  size: number;
  weight?: number;
  italic?: boolean;
  color?: string;
  tracking?: number;
}

const stampSeconds = 1 / drawingsPerSecond;
const stampRise = 0.07;
const tiny = 1e-6;

const setType = (
  context: Paint,
  { size, weight = 400, italic = false, tracking = 0 }: Setting
) => {
  context.font = `${italic ? "italic " : ""}${weight} ${size}px "${typeface}"`;
  context.letterSpacing = `${tracking * size}px`;
  context.fontKerning = "normal";
  context.textBaseline = "alphabetic";
};

export const printWords = (
  context: Paint,
  sentence: string,
  { setting, span, time }: { setting: Setting; span: Span; time: number }
) => {
  const words = sentence.split(" ");
  const starts = startsOfWords(sentence, span);
  const { x, y, size, color = brand.type } = setting;
  context.save();
  setType(context, setting);
  context.fillStyle = color;
  for (const [index, word] of words.entries()) {
    const since = time - starts[index];
    if (since >= -tiny) {
      const before = index === 0 ? "" : `${words.slice(0, index).join(" ")} `;
      const stamped = since < stampSeconds ? size * stampRise : 0;
      context.fillText(
        word,
        x + context.measureText(before).width,
        y - stamped
      );
    }
  }
  context.restore();
};

export const printRule = (
  context: Paint,
  {
    left,
    right,
    y,
    weight,
  }: { left: number; right: number; y: number; weight: number },
  share = 1
) => {
  if (share <= 0) {
    return;
  }
  context.fillStyle = brand.type;
  context.fillRect(left, y, (right - left) * easeInOut(share), weight);
};
