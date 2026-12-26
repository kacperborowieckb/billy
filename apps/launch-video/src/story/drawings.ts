import { drawingsPerSecond, framesPerSecond } from "./format";

const halfFrame = 0.5 / framesPerSecond;
const drawingsPerRedraw = 3;

export const drawingAt = (time: number) =>
  Math.floor((time + halfFrame) * drawingsPerSecond);

export const timeOf = (drawing: number) => drawing / drawingsPerSecond;

export const onDrawing = (time: number) =>
  timeOf(Math.round(time * drawingsPerSecond));

export const redrawAt = (time: number) =>
  Math.floor(drawingAt(time) / drawingsPerRedraw);
