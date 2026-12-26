import { materials } from "../palette";

const farAway = 6000;

export const paintDesk = (context: CanvasRenderingContext2D) => {
  context.fillStyle = materials.desk;
  context.fillRect(-farAway / 2, -farAway / 2, farAway * 1.5, farAway * 1.5);
};
