import { cancelFrame, frame, springValue } from "motion";

import { listen } from "../scripts/media";
import { springs } from "../scripts/springs";
import { whenActive } from "../scripts/watch";
import { billyIn } from "./billy";

const roundSeconds = 24;
const widestReach = 170;

export const startFlight = (host: HTMLElement, sky: HTMLElement) => {
  const billy = billyIn(host);
  const pace = springValue<number>(1, springs.scroll);
  let angle = 0;
  let seconds = 0;

  const fly = ({ delta }: { delta: number }) => {
    const speed = pace.get();
    seconds += delta / 1000;
    angle += (delta / 1000 / roundSeconds) * Math.PI * 2 * speed;
    const toTheLeft = Math.sin(angle);
    const reach = Math.min(widestReach, sky.clientWidth * 0.17);
    const x = Math.cos(angle) * reach;
    const y = Math.sin(angle * 2) * reach * 0.2 + Math.sin(seconds * 1.1) * 7;
    host.style.transform = `translate(${x}px, ${y}px) scale(${0.93 + toTheLeft * 0.07})`;
    billy?.glide({
      turn: toTheLeft < 0 ? 1 : -1,
      drift: 1,
      lean: Math.abs(toTheLeft) * 7 * speed + Math.sin(seconds * 0.8) * 2.5,
    });
  };

  billy?.glide({ turn: -1, drift: 1 });
  listen(host, "pointerenter", () => pace.set(0));
  listen(host, "pointerleave", () => pace.set(1));
  whenActive(sky, (active) => {
    cancelFrame(fly);
    if (active) {
      frame.update(fly, true);
    }
  });
};
