import type { Mood } from "./acts";
import { drawBilly, standingPoint } from "./figure";
import { billyLook } from "./look";
import type { Pens } from "./look";
import { PaperInk } from "./paper-ink";
import { Rig } from "./rig";

const viewSize = 448;
const viewLeft = 84;
const viewTop = 104;
const figureUnits = 288;
const lineOnScreen = 1.2;

const pensOf = (canvas: HTMLCanvasElement): Pens => {
  const style = getComputedStyle(canvas);
  const colorOf = (name: string) => style.getPropertyValue(name).trim();
  return {
    paper: colorOf("--color-paper"),
    ink: colorOf("--color-pen"),
    accent: colorOf("--color-pen-accent"),
  };
};

export interface PenBilly {
  rig: Rig;
  side: number;
  foot: { x: number; y: number };
  paint: () => void;
}

export const penBilly = (
  canvas: HTMLCanvasElement,
  { size, mood }: { size: number; mood: Mood }
): PenBilly => {
  const scale = size / figureUnits;
  const side =
    Math.round(viewSize * scale * devicePixelRatio) / devicePixelRatio;
  const density = devicePixelRatio * Math.ceil(2 / devicePixelRatio);
  canvas.width = Math.round(side * density);
  canvas.height = canvas.width;
  canvas.style.width = `${side}px`;
  canvas.style.height = `${side}px`;
  const rig = new Rig(billyLook, mood, Math.random() * 9);
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  const ink = new PaperInk(context, pensOf(canvas), lineOnScreen / scale);
  return {
    rig,
    side,
    foot: {
      x: (standingPoint.x + viewLeft) * scale,
      y: (standingPoint.y + viewTop) * scale,
    },
    paint: () => {
      ink.begin(rig.figure);
      drawBilly(ink, rig.figure, billyLook);
    },
  };
};
