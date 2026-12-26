import { around, grown } from "./scale";
import type { Box } from "./scale";
import { surfaceOf } from "./surface";
import type { Figure, Surface } from "./surface";

const mostPixels = 9_000_000;
const sharpest = 2;
const reliefReach = 10;

export class Sheet {
  density = 1;
  private readonly room: HTMLElement;
  private surface?: Surface;
  private figure?: Figure;
  private stained?: Box;

  constructor(room: HTMLElement) {
    this.room = room;
  }

  fit() {
    const { offsetWidth: width, offsetHeight: height } = this.room;
    this.density = Math.min(
      sharpest,
      Math.max(1, devicePixelRatio),
      Math.sqrt(mostPixels / (width * height))
    );
    const before = this.surface;
    const surface = surfaceOf({
      size: { width, height },
      density: this.density,
    });
    surface.canvas.className = "page";
    surface.canvas.ariaHidden = "true";
    surface.canvas.addEventListener("webglcontextlost", () => {
      if (this.surface === surface) {
        this.recover();
      }
    });
    surface.paint({ left: 0, top: 0, width, height });
    this.surface = surface;
    this.stained = undefined;
    if (before) {
      before.canvas.replaceWith(surface.canvas);
      before.release();
    } else {
      this.room.prepend(surface.canvas);
    }
  }

  private recover() {
    const { figure } = this;
    this.fit();
    if (figure) {
      this.show(figure);
    }
  }

  show(figure: Figure) {
    const { box } = figure;
    const seen: Box =
      box.width < 0
        ? { ...box, left: box.left + box.width, width: -box.width }
        : box;
    this.surface?.layFigure(figure);
    this.surface?.paint(
      grown(this.stained ? around(this.stained, seen) : seen, reliefReach)
    );
    this.figure = figure;
    this.stained = seen;
  }
}
