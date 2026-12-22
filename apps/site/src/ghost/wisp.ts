import artwork from "../../art/wisp.svg?raw";

const start = artwork.indexOf("<defs>");
const end = artwork.indexOf("</defs>") + "</defs>".length;

export const wispGradients = artwork.slice(start, end);
export const wisp = (size: number) =>
  `<svg class="wisp" width="${size}" height="${size}" viewBox="0 0 142 142" aria-hidden="true">${artwork.slice(end)}`;
