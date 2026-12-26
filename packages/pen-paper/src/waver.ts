import { lerp, noise, smooth } from "@repo/pen-billy/curves";

export const waver = (seed: number, at: number) => {
  const step = Math.floor(at);
  return (
    lerp(noise(seed + step), noise(seed + step + 1), smooth(at - step)) * 2 - 1
  );
};
