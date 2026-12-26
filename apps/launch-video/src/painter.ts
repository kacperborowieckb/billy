import { noise } from "@repo/pen-billy/curves";

import { PenActor } from "./actors/billy";
import { cameraAt, lookThrough } from "./camera";
import type { Camera } from "./camera";
import { paintClosing } from "./list/closing";
import { paintList } from "./list/list";
import { paintDesk } from "./paper/desk";
import { paintPad, paintPaper, paintRings, paintDots } from "./paper/notebook";
import { Surface } from "./paper/surface";
import { texturesFor } from "./paper/textures";
import type { Textures } from "./paper/textures";
import { paintBursts } from "./pictures/bursts";
import { paintForecast } from "./pictures/forecast";
import { paintChoice, paintHomes } from "./pictures/homes";
import { paintCord, paintPhone } from "./pictures/phone";
import { drawingAt, timeOf } from "./story/drawings";
import { page, screen } from "./story/format";
import { pulseAt } from "./story/pulse";

type Paint = CanvasRenderingContext2D;

const fibreSize = 0.8;
const tileSize = 512;
const grainStrength = 0.045;
const showsThrough = 0.1;

const sheetOf = (
  width: number,
  height: number,
  settings?: CanvasRenderingContext2DSettings
) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d", settings) as Paint;
};

export class Painter {
  private readonly context: Paint;
  private readonly sheet: Paint;
  private readonly before: Paint;
  private readonly density: number;
  private readonly textures: Textures;
  private readonly billy = new PenActor();
  private readonly surface: Surface;

  constructor(canvas: HTMLCanvasElement, density: number) {
    const width = Math.round(screen.width * density);
    const height = Math.round(screen.height * density);
    canvas.width = width;
    canvas.height = height;
    this.context = canvas.getContext("2d", { alpha: false }) as Paint;
    this.sheet = sheetOf(width, height, { alpha: false });
    this.before = sheetOf(width, height);
    this.surface = new Surface({ width, height });
    this.density = density;
    this.textures = texturesFor(this.context);
  }

  paint(at: number) {
    const { context, sheet, surface, density } = this;
    const drawing = drawingAt(at);
    const camera = cameraAt(at);
    lookThrough(sheet, camera, density);
    paintDesk(sheet);
    paintPad(sheet);
    paintPaper(sheet);
    paintDots(sheet, pulseAt(timeOf(drawing)));
    this.showDrawingBefore(drawing, camera);
    this.draw(sheet, drawing);
    this.layFibres();
    surface.paint(sheet.canvas, camera, at);
    context.resetTransform();
    context.drawImage(surface.canvas, 0, 0);
    lookThrough(context, camera, density);
    paintRings(context);
    this.finish(drawing);
  }

  private draw(context: Paint, drawing: number) {
    const time = timeOf(drawing);
    paintList(context, time);
    paintPhone(context, time);
    paintHomes(context, time);
    paintForecast(context, time);
    paintClosing(context, time);
    this.billy.paint(context, time);
    paintCord(context, time);
    paintChoice(context, time);
    paintBursts(context, time);
  }

  private showDrawingBefore(drawing: number, camera: Camera) {
    const { sheet, before, density } = this;
    if (drawing === 0) {
      return;
    }
    before.resetTransform();
    before.clearRect(0, 0, before.canvas.width, before.canvas.height);
    lookThrough(before, camera, density);
    this.draw(before, drawing - 1);
    sheet.save();
    sheet.resetTransform();
    sheet.globalAlpha = showsThrough;
    sheet.drawImage(before.canvas, 0, 0);
    sheet.restore();
  }

  private layFibres() {
    const { sheet, textures } = this;
    sheet.save();
    sheet.globalCompositeOperation = "multiply";
    textures.fibre.setTransform(new DOMMatrix().scale(fibreSize));
    sheet.fillStyle = textures.fibre;
    sheet.fillRect(0, 0, page.width, page.height);
    sheet.restore();
  }

  private finish(drawing: number) {
    const { context, density, textures } = this;
    const { width, height } = context.canvas;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.save();
    const edge = context.createRadialGradient(
      width / 2,
      height / 2,
      height * 0.45,
      width / 2,
      height / 2,
      width * 0.62
    );
    edge.addColorStop(0, "rgba(40, 34, 28, 0)");
    edge.addColorStop(1, "rgba(40, 34, 28, 0.1)");
    context.fillStyle = edge;
    context.fillRect(0, 0, width, height);
    context.globalCompositeOperation = "overlay";
    context.globalAlpha = grainStrength;
    textures.grain.setTransform(
      new DOMMatrix()
        .translateSelf(
          noise(drawing) * tileSize,
          noise(drawing + 0.5) * tileSize
        )
        .scaleSelf(density)
    );
    context.fillStyle = textures.grain;
    context.fillRect(0, 0, width, height);
    context.restore();
  }
}
