import type { Mood } from "@repo/pen-billy/acts";
import { drawBilly, standingPoint } from "@repo/pen-billy/figure";
import { billyLook } from "@repo/pen-billy/look";
import { PaperInk } from "@repo/pen-billy/paper-ink";
import { Rig } from "@repo/pen-billy/rig";
import { figureUnits, view } from "@repo/pen-billy/view";

import { colorOf } from "../paper/scale";
import type { Sheet } from "../paper/sheet";

const lineOnScreen = 1.6;

export interface Pose {
  x: number;
  line: number;
  rise?: number;
  flip?: number;
}

export class PenBilly {
  readonly rig: Rig;
  size = 0;
  private readonly sheet: Sheet;
  private readonly context = document
    .createElement("canvas")
    .getContext("2d") as CanvasRenderingContext2D;
  private ink?: PaperInk;

  constructor(sheet: Sheet, mood: Mood) {
    this.sheet = sheet;
    this.rig = new Rig(billyLook, mood, Math.random() * 9);
  }

  fit(size: number) {
    this.size = size;
    const { canvas } = this.context;
    canvas.width = Math.round(view.size * this.scale * this.sheet.density);
    canvas.height = canvas.width;
    this.ink = new PaperInk(
      this.context,
      {
        paper: colorOf("paper-page"),
        ink: colorOf("pen"),
        accent: colorOf("pen-accent"),
      },
      lineOnScreen / this.scale
    );
  }

  get scale() {
    return this.size / figureUnits;
  }

  paint({ x, line, rise = 0, flip = 1 }: Pose) {
    const { context, ink, rig, scale } = this;
    if (!ink) {
      return;
    }
    const side = view.size * scale;
    const top = line - rise - (standingPoint.y - view.top) * scale;
    ink.begin(rig.figure);
    drawBilly(ink, rig.figure, billyLook);
    this.sheet.show({
      picture: context.canvas,
      box: {
        left: x - (standingPoint.x - view.left) * scale * flip,
        top,
        width: side * flip,
        height: side,
      },
      foot: { x, y: line },
    });
  }
}
