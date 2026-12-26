import { noise } from "@repo/pen-billy/curves";

const tileSize = 512;

const tile = (size: number, paint: (data: Uint8ClampedArray) => void) => {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  const image = context.createImageData(size, size);
  paint(image.data);
  context.putImageData(image, 0, 0);
  return canvas;
};

const randomFrom = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
};

const grainTile = (seed: number, strength: number) =>
  tile(tileSize, (data) => {
    const random = randomFrom(seed);
    for (let index = 0; index < data.length; index += 4) {
      const value = 128 + (random() + random() + random() - 1.5) * strength;
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
      data[index + 3] = 255;
    }
  });

const fibres = 1500;

const fibreTile = () => {
  const canvas = document.createElement("canvas");
  canvas.width = tileSize * 2;
  canvas.height = tileSize * 2;
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.lineCap = "round";
  for (let index = 0; index < fibres; index += 1) {
    const x = noise(index) * canvas.width;
    const y = noise(index + 0.37) * canvas.height;
    const angle = noise(index + 0.71) * Math.PI * 2;
    const length = 4 + noise(index + 0.13) * 16;
    const bend = (noise(index + 0.53) - 0.5) * 12;
    context.strokeStyle = noise(index + 0.9) > 0.5 ? "#7d6f58" : "#5b6474";
    context.globalAlpha = 0.015 + noise(index + 0.21) * 0.035;
    context.lineWidth = 0.7 + noise(index + 0.33) * 0.9;
    context.beginPath();
    context.moveTo(x, y);
    context.quadraticCurveTo(
      x + Math.cos(angle) * length + bend,
      y + Math.sin(angle) * length - bend,
      x + Math.cos(angle) * length * 2,
      y + Math.sin(angle) * length * 2
    );
    context.stroke();
  }
  return canvas;
};

export interface Textures {
  grain: CanvasPattern;
  fibre: CanvasPattern;
}

export const texturesFor = (context: CanvasRenderingContext2D): Textures => {
  const patternOf = (canvas: HTMLCanvasElement) =>
    context.createPattern(canvas, "repeat") as CanvasPattern;
  return {
    grain: patternOf(grainTile(7, 150)),
    fibre: patternOf(fibreTile()),
  };
};
