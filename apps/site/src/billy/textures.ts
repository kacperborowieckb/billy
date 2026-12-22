import { noise } from "./curves";

export interface Hatching {
  gap: number;
  width: number;
  rough: number;
  alpha?: number;
  tint?: number;
}

const tileSize = 160;

export const hatching = (
  color: string,
  { gap, width, rough, alpha = 1, tint = 0 }: Hatching
) => {
  const tile = document.createElement("canvas");
  tile.width = tileSize;
  tile.height = tileSize;
  const context = tile.getContext("2d");
  if (!context) {
    return tile;
  }
  context.fillStyle = color;
  context.strokeStyle = color;
  context.lineCap = "round";
  context.globalAlpha = tint;
  context.fillRect(0, 0, tileSize, tileSize);
  const lines = Math.round(tileSize / gap);
  for (let index = 0; index < lines; index += 1) {
    const x = (index / lines) * tileSize;
    const drift = Math.sin(index * 2.4) * rough;
    context.globalAlpha = alpha * (0.65 + noise(index + 3) * 0.35);
    context.lineWidth = width * (0.7 + noise(index * 7) * 0.6);
    for (const shift of [-tileSize, 0, tileSize]) {
      const left = x + shift;
      context.beginPath();
      context.moveTo(left, tileSize);
      context.quadraticCurveTo(
        left + tileSize / 2 + drift,
        tileSize / 2 + drift,
        left + tileSize,
        0
      );
      context.stroke();
    }
  }
  return tile;
};
