import { clamp } from "@repo/pen-billy/curves";

export interface Span {
  from: number;
  to: number;
}

export const during = (from: number, seconds: number): Span => ({
  from,
  to: from + seconds,
});

export const shareOf = ({ from, to }: Span, time: number) =>
  clamp((time - from) / (to - from));

export const easeInOut = (share: number) => {
  const at = clamp(share);
  return at < 0.5 ? 4 * at ** 3 : 1 - (2 - 2 * at) ** 3 / 2;
};
