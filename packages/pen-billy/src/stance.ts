import type { Outline, Point } from "./curves";
import { between, oval } from "./curves";
import type { Stride } from "./gait";

const hipSize = 49;
const chestSize = 43.5;
const waistSize = (hipSize + chestSize) / 2;

type At = (across: number, down: number) => Point;

export interface Stance {
  hips: Point;
  chest: Point;
  torso: Outline;
  shade: Outline;
  belly: Outline;
  bellyLight: Outline;
}

const around =
  ([x, y]: Point, size: number): At =>
  (across, down) => [x + across * size, y + down * size];

export const stanceOf = ({ hipsRise, chestRise }: Stride): Stance => {
  const hips: Point = [120, 182.5 - hipsRise];
  const chest: Point = [189.5, 185.5 - chestRise];
  const hip = around(hips, hipSize);
  const rib = around(chest, chestSize);
  const waist = around(between(hips, chest, 0.52), waistSize);
  const firstPoint = -2.3;
  return {
    hips,
    chest,
    torso: [
      rib(-0.3, -0.98),
      waist(-0.04, -1.03),
      hip(0.1, -1.02),
      hip(-0.52, -0.84),
      hip(-0.92, -0.32),
      hip(-0.97, 0.3),
      hip(-0.62, 0.8),
      hip(0.15, 0.95),
      waist(0.09, 0.92),
      rib(0.15, 0.96),
      rib(0.78, 0.64),
      rib(1.02, 0),
      rib(0.5, -0.85),
    ],
    shade: [
      hip(-0.94, -0.1),
      hip(-0.97, 0.3),
      hip(-0.62, 0.8),
      hip(-0.2, 0.92),
      hip(0.15, 0.95),
      waist(0.09, 0.92),
      rib(0.15, 0.96),
      rib(0.78, 0.64),
      rib(0.5, 0.45),
      waist(0.13, 0.55),
      hip(0.1, 0.6),
      hip(-0.45, 0.55),
      hip(-0.82, 0.2),
    ],
    belly: oval(rib(0.23, 0.3), {
      rx: chestSize * 0.62,
      ry: chestSize * 0.86,
      count: 14,
      from: firstPoint,
    }),
    bellyLight: oval(rib(0.25, 0.16), {
      rx: chestSize * 0.46,
      ry: chestSize * 0.66,
      count: 12,
      from: firstPoint,
    }),
  };
};
