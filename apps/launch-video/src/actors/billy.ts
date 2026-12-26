import { drawBilly } from "@repo/pen-billy/figure";
import { PaperInk, redrawsPerSecond } from "@repo/pen-billy/paper-ink";
import { view } from "@repo/pen-billy/view";

import { brand, materials } from "../palette";
import { redrawAt } from "../story/drawings";
import { page } from "../story/format";
import { billyScale, isBehindLine, lineUnder } from "./entrances";
import { billyAt, filmLook, onPage } from "./performance";
import type { Appearance } from "./performance";

const lineWidth = 4;
const shadowReach = 14;
const edgeOfLine = 2;
const canvasStep = 64;
const largestCanvas = 2048;
const bellyHeight = 92 * billyScale;

const lowestSeen = ({ visit, place }: Appearance, time: number) =>
  isBehindLine(visit, time)
    ? lineUnder(visit, time) + edgeOfLine
    : place[1] + shadowReach;

export class PenActor {
  private readonly context = document
    .createElement("canvas")
    .getContext("2d") as CanvasRenderingContext2D;
  private readonly ink = new PaperInk(
    this.context,
    { paper: materials.paper, ink: brand.pen, accent: brand.accent },
    lineWidth
  );

  paint(target: CanvasRenderingContext2D, time: number) {
    const appearance = billyAt(time);
    if (!appearance.isSeen) {
      return;
    }
    const { figure, place, facing, spin } = appearance;
    const size = view.size * billyScale;
    this.fitTo(size * target.getTransform().a);
    this.ink.begin({
      ...figure,
      time: (redrawAt(time) + 0.5) / redrawsPerSecond,
    });
    drawBilly(this.ink, figure, filmLook);
    const [left, top] = onPage({ place, facing: 1 }, [view.left, view.top]);
    target.save();
    target.translate(place[0], place[1] - bellyHeight);
    target.scale(facing, 1);
    target.rotate(spin);
    target.translate(-place[0], bellyHeight - place[1]);
    target.beginPath();
    target.rect(-page.width, 0, page.width * 3, lowestSeen(appearance, time));
    target.clip();
    target.drawImage(this.context.canvas, left, top, size, size);
    target.restore();
  }

  private fitTo(pixels: number) {
    const { canvas } = this.context;
    const width = Math.min(
      largestCanvas,
      Math.ceil(pixels / canvasStep) * canvasStep
    );
    if (canvas.width !== width) {
      canvas.width = width;
      canvas.height = width;
    }
  }
}
