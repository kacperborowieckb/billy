import { clamp } from "@repo/pen-billy/curves";

import { landsAt } from "../actors/entrances";
import { visits } from "../actors/script";

const waveHeight = 10;
const waveWidth = 78;
const waveSpeed = 1650;
const lastsFor = 0.7;

export interface Pulse {
  line: number;
  riseAt: (x: number) => number;
}

export const pulseAt = (time: number): Pulse | undefined => {
  const visit = visits.findLast((candidate) => landsAt(candidate) <= time);
  const passed = visit ? time - landsAt(visit) : lastsFor;
  if (!visit || passed >= lastsFor) {
    return undefined;
  }
  const strength = clamp(passed / 0.05) * clamp((lastsFor - passed) / 0.5);
  return {
    line: visit.line,
    riseAt: (x) => {
      const away = Math.abs(x - visit.x) - passed * waveSpeed;
      const crest = Math.exp(-((away / waveWidth) ** 2));
      const wake = Math.exp(-(((away + waveWidth * 2) / waveWidth) ** 2));
      return (crest - wake * 0.4) * waveHeight * strength;
    },
  };
};
