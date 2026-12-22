import { drawBilly, standingPoint } from "./figure";
import type { Look } from "./looks";
import { PaperInk } from "./paper-ink";
import type { Figure } from "./rig";
import { VectorInk } from "./vector-ink";
import type { Mark } from "./vector-ink";

export type Surface = (figure: Figure) => void;

const svgNamespace = "http://www.w3.org/2000/svg";

const createShape = (name: string) =>
  document.createElementNS(svgNamespace, name);

const writer = () => {
  const written = new WeakMap<Element, Mark>();
  return (element: Element, next: Mark) => {
    const before = written.get(element) ?? {};
    for (const name of Object.keys({ ...before, ...next })) {
      const value = next[name];
      if (value === undefined) {
        element.removeAttribute(name);
      } else if (value !== before[name]) {
        element.setAttribute(name, String(value));
      }
    }
    written.set(element, next);
  };
};

const createClip = (id: string) => {
  const clip = createShape("clipPath");
  clip.id = id;
  clip.append(createShape("path"));
  return clip;
};

export const vectorSurface = (
  svg: SVGSVGElement,
  look: Look
): Surface | undefined => {
  const clips = svg.querySelector("[data-clips]");
  const marks = svg.querySelector("[data-marks]");
  if (!(clips && marks)) {
    return;
  }
  const write = writer();
  marks.replaceChildren();
  return (figure) => {
    const ink = new VectorInk(look, svg.id);
    drawBilly(ink, figure, { look, crop: "whole" });
    const { drawing } = ink;
    for (const [index, d] of drawing.clips.entries()) {
      if (!clips.children[index]) {
        clips.append(createClip(`${svg.id}-clip${index}`));
      }
      write(clips.children[index].children[0], { d });
    }
    for (const [index, mark] of drawing.marks.entries()) {
      if (!marks.children[index]) {
        marks.append(createShape("path"));
      }
      write(marks.children[index], mark);
    }
    for (const spare of [...marks.children].slice(drawing.marks.length)) {
      write(spare, { d: "" });
    }
    const { size } = figure.stride;
    const { x, y } = standingPoint;
    marks.setAttribute(
      "transform",
      `translate(${x} ${y}) scale(${size}) translate(${-x} ${-y})`
    );
  };
};

export const paperSurface = (
  svg: SVGSVGElement,
  look: Look
): Surface | undefined => {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) {
    return;
  }
  canvas.className = "billy-paper";
  svg.replaceWith(canvas);
  const ink = new PaperInk(context, look.sheet);
  const measure = () => {
    const side = Math.round(canvas.clientWidth * window.devicePixelRatio);
    if (side > 0 && side !== canvas.width) {
      canvas.width = side;
      canvas.height = side;
    }
  };
  return (figure) => {
    measure();
    ink.begin(figure);
    drawBilly(ink, figure, { look, crop: "whole" });
  };
};
