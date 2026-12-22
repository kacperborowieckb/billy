import type { Mood } from "./acts";
import { drawBilly, viewBoxes } from "./figure";
import type { Crop } from "./figure";
import { looks, siteLook } from "./looks";
import type { LookName } from "./looks";
import { Rig } from "./rig";
import { paintsOf, VectorInk } from "./vector-ink";
import type { Drawing, Mark } from "./vector-ink";

interface Portrayal {
  look?: LookName;
  mood?: Mood;
  crop?: Crop;
  size?: number;
}

const portraitThickness = 1.7;
const roundLines = 'stroke-linecap="round" stroke-linejoin="round"';
const maker = import.meta.env.SSR ? "s" : "c";
let made = 0;

const attributesOf = (mark: Mark) =>
  Object.entries(mark)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `${name}="${value}"`)
    .join(" ");

const insideOf = ({ clips, marks }: Drawing, id: string) => {
  const clipPaths = clips
    .map(
      (d, index) =>
        `<clipPath id="${id}-clip${index}"><path d="${d}"/></clipPath>`
    )
    .join("");
  const paths = marks.map((mark) => `<path ${attributesOf(mark)}/>`).join("");
  return `<g data-clips>${clipPaths}</g><g data-marks ${roundLines}>${paths}</g>`;
};

export const billyMarkup = ({
  look: name = siteLook,
  mood = "idle",
  crop = "whole",
  size,
}: Portrayal = {}) => {
  made += 1;
  const id = `billy-${maker}${made}`;
  const look = looks[name];
  const ink = new VectorInk(
    look,
    id,
    crop === "portrait" ? portraitThickness : 1
  );
  drawBilly(ink, new Rig(look, mood).figure, { look, crop });
  const box = size ? ` width="${size}" height="${size}"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" class="billy-figure" id="${id}"${box} viewBox="${viewBoxes[crop]}" aria-hidden="true"><defs>${paintsOf(look, id)}</defs>${insideOf(ink.drawing, id)}</svg>`;
};
