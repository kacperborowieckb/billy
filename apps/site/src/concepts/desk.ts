import { animate } from "motion";

import { billyIn } from "../billy/billy";
import { startMotes } from "../scripts/motes";
import { springs } from "../scripts/springs";
import { inSequence, wait } from "../scripts/timing";
import { isReduced } from "../scripts/watch";
import { find, findAll } from "../world/scenes";
import { errands } from "./hand-story";

const stepMilliseconds = 620;
const dragDistance = 6;
const catchReach = 1.1;
const firstHandMilliseconds = 1600;

const desk = find("[data-desk]");
const stage = find("[data-result-stage]");
const working = find("[data-working]");
const host = find(".middle [data-billy]");
const billy = billyIn(host);
const slips = findAll<HTMLButtonElement>("[data-errand]");
let run = 0;
let hasHanded = false;

const centerOf = (element: HTMLElement) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2, width };
};

const moved = new WeakMap<HTMLElement, { x: number; y: number }>();

const flyToBilly = async (slip: HTMLElement) => {
  const from = moved.get(slip) ?? { x: 0, y: 0 };
  const own = centerOf(slip);
  const his = centerOf(host);
  billy?.watch(own);
  await animate(
    slip,
    {
      x: [from.x, from.x + his.x - own.x],
      y: [from.y, from.y + his.y - own.y],
      scale: [1, 0.18],
      opacity: [1, 1, 0],
    },
    { duration: 0.55, ease: [0.5, 0, 0.75, 0.6] }
  );
  billy?.watch();
};

const giveBack = (html: string) => {
  stage.innerHTML = html;
  const thing = stage.firstElementChild;
  if (thing && !isReduced()) {
    animate(
      thing,
      { opacity: [0, 1], y: [190, 0], scale: [0.25, 1], rotate: [-7, 0] },
      { type: "spring", duration: 0.8, bounce: 0.28 }
    );
  }
};

const returnSlips = (except: HTMLElement) => {
  for (const slip of slips) {
    if (slip !== except && slip.classList.contains("is-handed")) {
      slip.classList.remove("is-handed");
      slip.disabled = false;
      moved.delete(slip);
      animate(
        slip,
        { x: 0, y: 0, scale: [0.9, 1], opacity: [0, 1] },
        { duration: isReduced() ? 0 : 0.4 }
      );
    }
  }
};

const hand = async (slip: HTMLButtonElement) => {
  const errand = errands.find(({ id }) => id === slip.dataset.errand);
  if (!errand || slip.disabled) {
    return;
  }
  run += 1;
  hasHanded = true;
  const id = run;
  slip.disabled = true;
  billy?.holdStar(false);
  const previous = stage.firstElementChild;
  if (previous && !isReduced()) {
    animate(previous, { opacity: 0, y: -30 }, { duration: 0.25 });
  }
  if (!isReduced()) {
    await flyToBilly(slip);
  }
  slip.classList.add("is-handed");
  returnSlips(slip);
  if (id !== run) {
    return;
  }
  stage.replaceChildren();
  await inSequence(errand.work, (step) => {
    if (id === run) {
      working.textContent = step;
    }
    return wait(stepMilliseconds);
  });
  if (id !== run) {
    return;
  }
  working.textContent = "";
  giveBack(errand.thing);
  billy?.holdStar(true);
};

const letDrag = (slip: HTMLButtonElement) => {
  let start: { x: number; y: number } | undefined;
  let hasDragged = false;
  slip.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse") {
      start = { x: event.clientX, y: event.clientY };
      hasDragged = false;
      slip.setPointerCapture(event.pointerId);
    }
  });
  slip.addEventListener("pointermove", (event) => {
    if (!start || slip.disabled) {
      return;
    }
    const offset = { x: event.clientX - start.x, y: event.clientY - start.y };
    hasDragged ||= Math.hypot(offset.x, offset.y) > dragDistance;
    if (hasDragged) {
      hasHanded = true;
      moved.set(slip, offset);
      slip.style.transform = `translate(${offset.x}px, ${offset.y}px)`;
    }
  });
  slip.addEventListener("pointerup", () => {
    start = undefined;
    if (!hasDragged) {
      return;
    }
    const own = centerOf(slip);
    const his = centerOf(host);
    if (Math.hypot(own.x - his.x, own.y - his.y) < his.width * catchReach) {
      hand(slip);
    } else {
      moved.delete(slip);
      animate(slip, { x: 0, y: 0 }, springs.settle);
    }
  });
  slip.addEventListener("click", () => {
    if (!hasDragged) {
      hand(slip);
    }
    hasDragged = false;
  });
};

export const startDesk = () => {
  for (const slip of slips) {
    letDrag(slip);
  }
  startMotes(desk);
  window.setTimeout(() => {
    const [first] = slips;
    if (first && !hasHanded) {
      hand(first);
    }
  }, firstHandMilliseconds);
};
