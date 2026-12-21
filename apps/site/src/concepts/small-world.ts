import { animate, cancelFrame, frame, springValue } from "motion";

import { billyIn, startBillys } from "../billy/billy";
import { startMasthead } from "../scripts/masthead";
import { startNight } from "../scripts/night";
import { isReduced, whenActive } from "../scripts/watch";
import { find, findAll } from "../world/scenes";
import { createBall } from "./ball";
import { createFlow } from "./flow";
import { startShow } from "./show";

const walkAngles = [30, -36, 40, -26];

const open = find("[data-open]");
const globe = find("[data-globe]");
const source = find("[data-source]");
const keeper = find("[data-keeper]");
const picks = findAll<HTMLButtonElement>("[data-pick]");
const tells = findAll("[data-tell]");

startMasthead();
startBillys();
startNight();

const flowTo = createFlow(source);
const billy = billyIn(keeper);
let walk = walkAngles[0] ?? 0;

const walkTo = (next: number) => {
  const from = walk;
  walk = next;
  animate(from, next, {
    duration: isReduced() ? 0 : 1.9,
    ease: [0.45, 0, 0.25, 1],
    onUpdate: (angle) => keeper.style.setProperty("--walk", `${angle}deg`),
  });
};

const show = (index: number) => {
  flowTo(index);
  walkTo(walkAngles[index] ?? 0);
  billy?.play("hop");
  for (const [order, button] of picks.entries()) {
    button.setAttribute("aria-pressed", String(order === index));
  }
  for (const [order, tell] of tells.entries()) {
    tell.classList.toggle("is-on", order === index);
  }
};

const play = startShow({
  host: open,
  phone: find(".phone", open),
  onTalk: show,
});
for (const [index, button] of picks.entries()) {
  button.addEventListener("click", () => play(index));
}

const startBall = () => {
  const drawBall = createBall(
    find<HTMLCanvasElement>("[data-ball]"),
    find<HTMLCanvasElement>("[data-landscape]", source)
  );
  if (!drawBall || isReduced()) {
    return;
  }
  const turnX = springValue<number>(0, { stiffness: 40, damping: 16 });
  const turnY = springValue<number>(0, { stiffness: 40, damping: 16 });
  let seconds = 0;
  open.addEventListener("pointermove", ({ clientX, clientY }) => {
    turnX.set((clientX / window.innerWidth - 0.5) * 0.14);
    turnY.set((clientY / window.innerHeight - 0.5) * 0.08);
  });
  const live = ({ delta }: { delta: number }) => {
    if (!source.classList.contains("is-living")) {
      return;
    }
    globe.classList.add("is-round");
    seconds += delta / 1000;
    drawBall(turnX.get() + Math.sin(seconds * 0.16) * 0.07, turnY.get());
  };
  whenActive(open, (active) => {
    cancelFrame(live);
    if (active) {
      frame.postRender(live, true);
    }
  });
};

startBall();
