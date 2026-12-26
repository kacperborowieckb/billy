import { ReliefPaper } from "@repo/pen-paper/relief";
import type { Size } from "@repo/pen-paper/relief";

import { colorOf, unit } from "./scale";
import type { Box, Place } from "./scale";
import { pageOnScreen } from "./scene";

interface Layout {
  size: Size;
  density: number;
}

export interface Figure {
  picture: HTMLCanvasElement;
  box: Box;
  foot: Place;
}

export interface Surface {
  canvas: HTMLCanvasElement;
  layFigure: (figure: Figure) => void;
  paint: (part: Box) => void;
  release: () => void;
}

const inUnits = ({ left, top, width, height }: Box) =>
  [left, top, width, height].map((length) => length / unit);

const outOfSight: Box = { left: -999, top: -999, width: 1, height: 1 };

const canvasFor = ({ size, density }: Layout) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(size.width * density);
  canvas.height = Math.round(size.height * density);
  return canvas;
};

const reliefOf = (layout: Layout): Surface => {
  const { size, density } = layout;
  const canvas = canvasFor(layout);
  const paper = new ReliefPaper(canvas, {
    scene: pageOnScreen,
    size: { width: size.width / unit, height: size.height / unit },
    color: colorOf("paper-page"),
  });
  const { gl } = paper;
  paper.set("screenHeight", canvas.height);
  paper.set("pixelsPerUnit", density * unit);
  paper.set("figurePlace", ...inUnits(outOfSight));
  const layPicture = paper.layer("figure");
  gl.enable(gl.SCISSOR_TEST);
  return {
    canvas,
    layFigure: ({ picture, box, foot }) => {
      layPicture(picture);
      paper.set("figurePlace", ...inUnits(box));
      paper.set("foot", foot.x / unit, foot.y / unit);
    },
    paint: ({ left, top, width, height }) => {
      gl.scissor(
        Math.floor(left * density),
        Math.floor(canvas.height - (top + height) * density),
        Math.ceil(width * density) + 1,
        Math.ceil(height * density) + 1
      );
      paper.draw();
    },
    release: () => paper.release(),
  };
};

const flatOf = (layout: Layout): Surface => {
  const { density } = layout;
  const canvas = canvasFor(layout);
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  let figure: Figure | undefined;
  return {
    canvas,
    layFigure: (next) => {
      figure = next;
    },
    paint: ({ left, top, width, height }) => {
      context.setTransform(density, 0, 0, density, 0, 0);
      context.fillStyle = colorOf("paper-page");
      context.fillRect(left, top, width, height);
      if (figure) {
        const { picture, box } = figure;
        context.translate(box.left, box.top);
        context.scale(box.width / picture.width, box.height / picture.height);
        context.drawImage(picture, 0, 0);
      }
    },
    release: () => {
      figure = undefined;
    },
  };
};

export const surfaceOf = (layout: Layout) => {
  try {
    return reliefOf(layout);
  } catch {
    return flatOf(layout);
  }
};
