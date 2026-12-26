import { noise, rotated } from "@repo/pen-billy/curves";
import type { Outline, Point } from "@repo/pen-billy/curves";

import letters from "./letters.json" with { type: "json" };
import { waver } from "./waver";

const unitsPerEm = 1000;
const wander = 0.034;
const tilt = 0.05;
const sizeChange = 0.075;
const drift = 0.05;
const driftLength = 190;
const bend = 20;
const bendLength = 330;
const spaceWidth = 0.33;
const letterGap = 0.03;

interface Letter {
  advance: number;
  strokes: readonly (readonly number[])[][];
}

export interface Placement {
  x: number;
  y: number;
  size: number;
}

export interface Handwriting {
  lines: Outline[];
  width: number;
}

const alphabet = letters as Record<string, Letter>;

export const canWrite = (words: string) =>
  [...words].every((letter) => letter in alphabet);

const strokesOf = (
  { strokes }: Letter,
  { x, y, size }: Placement,
  seed: number
): Outline[] => {
  const scale = size / unitsPerEm;
  const turn = (noise(seed + 1) - 0.5) * tilt;
  const base: Point = [x, y + (noise(seed + 2) - 0.5) * wander * size];
  return strokes.map((stroke) =>
    stroke.map(([dx, dy]) => {
      const across = dx + waver(seed + 4, dy / bendLength + 9) * bend;
      const up = dy + waver(seed + 6, dx / bendLength + 9) * bend;
      return rotated(
        [base[0] + across * scale, base[1] - up * scale],
        base,
        turn
      );
    })
  );
};

export const handwriting = (
  words: string,
  { x, y, size }: Placement
): Handwriting => {
  const lines: Outline[] = [];
  let pen = x;
  for (const [index, name] of [...words].entries()) {
    if (name === " ") {
      pen += spaceWidth * size;
      continue;
    }
    const letter = alphabet[name];
    if (!letter) {
      throw new Error(`The hand has no letter "${name}"`);
    }
    const seed = index * 7.3 + words.length * 3.1 + y * 0.01;
    const written = size * (1 + (noise(seed) - 0.5) * sizeChange);
    const onLine = y + waver(y * 0.7, pen / driftLength) * drift * size;
    lines.push(
      ...strokesOf(letter, { x: pen, y: onLine, size: written }, seed)
    );
    pen += (letter.advance / unitsPerEm) * written + letterGap * size;
  }
  return { lines, width: pen - x };
};
