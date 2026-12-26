import { ReliefPaper } from "@repo/pen-paper/relief";
import type { Size } from "@repo/pen-paper/relief";

import type { Camera } from "../camera";
import { materials } from "../palette";
import { page, screen } from "../story/format";
import { sheetFromAbove } from "./surface-shader";

export class Surface {
  readonly canvas = document.createElement("canvas");
  private readonly paper: ReliefPaper;
  private readonly lay: (sheet: HTMLCanvasElement) => void;

  constructor({ width, height }: Size) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.paper = new ReliefPaper(this.canvas, {
      scene: sheetFromAbove,
      size: page,
      color: materials.paper,
    });
    this.paper.set("pixels", width, height);
    this.paper.set("view", screen.width, screen.height);
    this.lay = this.paper.layer("sheet");
  }

  paint(sheet: HTMLCanvasElement, { x, y, zoom }: Camera, time: number) {
    this.lay(sheet);
    this.paper.set("camera", x, y, zoom);
    this.paper.set("time", time);
    this.paper.draw();
  }
}
