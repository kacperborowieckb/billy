import { find } from "./scenes";

type Color = readonly [red: number, green: number, blue: number];

interface Band {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface EdgeView {
  sky: number;
  turn: number;
  tint: Color;
  depth: number;
  away: number;
  top: boolean;
  bottom: boolean;
}

const samples = 64;
const channels = 4;
const brightest = 255;
const skyTop: Band = { left: 0.3, top: 0.06, width: 0.4, height: 0.06 };
const skyBottom: Band = { left: 0.3, top: 0.9, width: 0.4, height: 0.08 };
const meadow: Band = { left: 0, top: 0.87, width: 1, height: 0.11 };
const deepShade = 0.34;
const arrivesAt = 0.8;

const mix = (from: Color, to: Color, share: number): Color => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
  from[2] + (to[2] - from[2]) * share,
];

const cssOf = (color: Color) =>
  `color(srgb ${color.map((channel) => Math.min(1, channel / brightest).toFixed(3)).join(" ")})`;

const load = async (source: string) => {
  const image = new Image();
  image.src = source;
  await image.decode();
  return image;
};

const colorsAlong = (image: HTMLImageElement, band: Band): Color[] => {
  const canvas = document.createElement("canvas");
  canvas.width = samples;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    return [];
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(
    image,
    band.left * image.naturalWidth,
    band.top * image.naturalHeight,
    band.width * image.naturalWidth,
    band.height * image.naturalHeight,
    0,
    0,
    samples,
    1
  );
  const { data } = context.getImageData(0, 0, samples, 1);
  return Array.from({ length: samples }, (_, index) => {
    const [red = 0, green = 0, blue = 0] = data.subarray(index * channels);
    return [red, green, blue] as const;
  });
};

const average = (colors: readonly Color[]): Color => {
  let sum: Color = [0, 0, 0];
  for (const [red, green, blue] of colors) {
    sum = [sum[0] + red, sum[1] + green, sum[2] + blue];
  }
  return mix([0, 0, 0], sum, 1 / Math.max(1, colors.length));
};

const black: Color = [0, 0, 0];

export const createEdges = async (skies: readonly string[]) => {
  const top = find("[data-edge='top']");
  const bottom = find("[data-edge='bottom']");
  const [strip, ...paintings] = await Promise.all(
    ["world", ...skies].map((name) => load(`/${name}.webp`))
  );
  if (!strip) {
    return;
  }
  const grass = colorsAlong(strip, meadow);
  const tops = paintings.map((image) => average(colorsAlong(image, skyTop)));
  const bottoms = paintings.map((image) =>
    average(colorsAlong(image, skyBottom))
  );

  const grassAt = (turn: number) => {
    const place = (((turn % 1) + 1) % 1) * samples;
    const index = Math.floor(place);
    return mix(
      grass[index % samples] ?? black,
      grass[(index + 1) % samples] ?? black,
      place - index
    );
  };

  return (view: EdgeView) => {
    top.classList.toggle("is-tinting", view.top);
    bottom.classList.toggle("is-tinting", view.bottom);
    const index = Math.floor(view.sky);
    const from = tops[index] ?? black;
    const arrived = Math.max(0, view.sky - index - arrivesAt) / (1 - arrivesAt);
    top.style.backgroundColor = cssOf(
      mix(from, tops[index + 1] ?? from, arrived)
    );
    const [red, green, blue] = grassAt(view.turn);
    const light = 1 - deepShade * view.depth;
    const ground: Color = [
      red * view.tint[0] * light,
      green * view.tint[1] * light,
      blue * view.tint[2] * light,
    ];
    bottom.style.backgroundColor = cssOf(
      mix(ground, bottoms[Math.round(view.sky)] ?? ground, view.away)
    );
  };
};
