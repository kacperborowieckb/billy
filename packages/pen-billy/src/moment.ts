import { smooth } from "./curves";
import type { Pose } from "./pose";

export interface Moment {
  time: number;
  since: number;
  look: readonly [x: number, y: number];
  turn: readonly [x: number, y: number];
}

export type Act = (moment: Moment) => Pose;

export const breathing = (time: number) => {
  const share = (time / 3.4) % 1;
  return share < 0.4
    ? smooth(share / 0.4) * 2 - 1
    : 1 - smooth((share - 0.4) / 0.5) * 2;
};

export const flag = (isOn: boolean) => (isOn ? 1 : 0);
