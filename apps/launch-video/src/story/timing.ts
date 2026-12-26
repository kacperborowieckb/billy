import { clamp } from "@repo/pen-billy/curves";

export const easeOut = (share: number) => 1 - (1 - clamp(share)) ** 3;

const speedsUpFor = 0.2;

export const cruise = (share: number) => {
  const at = clamp(share);
  const speed = 1 / (1 - speedsUpFor);
  const ramp = (part: number) => (speed * part ** 2) / (2 * speedsUpFor);
  if (at < speedsUpFor) {
    return ramp(at);
  }
  return at > 1 - speedsUpFor
    ? 1 - ramp(1 - at)
    : speed * (at - speedsUpFor / 2);
};

const overshoot = 1.9;

export const easeOutBack = (share: number) => {
  const left = clamp(share) - 1;
  return 1 + (overshoot + 1) * left ** 3 + overshoot * left ** 2;
};
