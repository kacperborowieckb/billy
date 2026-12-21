import { animate, frame } from "motion";

import { billyIn } from "../billy/billy";
import { checkMark } from "../scripts/markup";
import { listen } from "../scripts/media";
import { startMotes } from "../scripts/motes";
import { springs } from "../scripts/springs";
import { inSequence, wait } from "../scripts/timing";
import { isReduced } from "../scripts/watch";
import { errands } from "./errands";
import type { Errand } from "./errands";
import { find, findAll } from "./scenes";

const stepMilliseconds = 1000;
const dragDistance = 6;
const catchReach = 1.1;
const flickSpeed = 0.11;
const flickAim = 0.8;
const flickFreshness = 100;
const firstHandMilliseconds = 2400;
const roomUnderHeadline = 18;

const desk = find("[data-desk]");
const stage = find("[data-result-stage]");
const working = find("[data-working]");
const headline = find("[data-head]");
const host = find(".middle [data-billy]");
const billy = billyIn(host);
const slips = findAll<HTMLButtonElement>("[data-errand]");
let run = 0;
let hasHanded = false;

const centerOf = (element: HTMLElement) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2, width };
};

const fitUnderHeadline = (holder: HTMLElement) => {
  const card = holder.firstElementChild;
  if (!(card instanceof HTMLElement)) {
    return;
  }
  const room =
    holder.getBoundingClientRect().bottom -
    headline.getBoundingClientRect().bottom -
    roomUnderHeadline;
  holder.style.scale = String(Math.min(1, room / card.offsetHeight));
};

const refit = () => {
  fitUnderHeadline(stage);
  fitUnderHeadline(working);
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
    { duration: 0.55, ease: [0.23, 1, 0.32, 1] }
  );
  billy?.watch();
};

const progressOf = ({ ask, work }: Errand) =>
  `<div class="progress"><p class="progress-ask">${ask}</p><ol>${work.map(({ doing }) => `<li><span class="progress-mark">${checkMark()}</span><span>${doing}</span></li>`).join("")}</ol></div>`;

const showProgress = (errand: Errand) => {
  working.innerHTML = progressOf(errand);
  fitUnderHeadline(working);
  const card = working.firstElementChild;
  if (card && !isReduced()) {
    animate(
      card,
      { opacity: [0, 1], y: [60, 0], scale: [0.95, 1] },
      { type: "spring", duration: 0.5, bounce: 0.25 }
    );
  }
};

const workThrough = async ({ work }: Errand, isCurrent: () => boolean) => {
  const rows = findAll("li", working);
  await inSequence([...work.entries()], async ([index, { done }]) => {
    if (!isCurrent()) {
      return;
    }
    const row = rows[index];
    row?.classList.add("is-doing");
    await wait(stepMilliseconds);
    if (row && isCurrent()) {
      row.classList.replace("is-doing", "is-done");
      find("span:last-child", row).textContent = done;
    }
  });
  await wait(350);
};

const nextAfter = (handed: HTMLButtonElement) => {
  const place = slips.indexOf(handed);
  return [...slips.slice(place + 1), ...slips.slice(0, place)].find(
    (slip) => slip.offsetParent && !slip.disabled
  );
};

const invite = (handed: HTMLButtonElement) => {
  const next = nextAfter(handed);
  for (const slip of slips) {
    slip.classList.toggle("is-next", slip === next);
  }
};

const giveBack = (html: string) => {
  stage.innerHTML = html;
  fitUnderHeadline(stage);
  const thing = stage.firstElementChild;
  if (thing instanceof HTMLElement && !isReduced()) {
    thing.style.transformOrigin = "50% 100%";
    animate(
      thing,
      { opacity: [0, 1], y: [150, 0], scale: [0.5, 1], rotate: [-7, 0] },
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
        { duration: isReduced() ? 0 : 0.25, ease: [0.23, 1, 0.32, 1] }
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
  if (document.activeElement === slip) {
    nextAfter(slip)?.focus({ preventScroll: true });
  }
  slip.disabled = true;
  billy?.holdStar(false);
  working.replaceChildren();
  const previous = stage.firstElementChild;
  if (previous && !isReduced()) {
    animate(
      previous,
      { opacity: 0, y: -30 },
      { duration: 0.25, ease: [0.23, 1, 0.32, 1] }
    );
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
  showProgress(errand);
  billy?.work(true);
  await workThrough(errand, () => id === run);
  if (id !== run) {
    return;
  }
  working.replaceChildren();
  billy?.work(false);
  giveBack(errand.thing);
  invite(slip);
  billy?.holdStar(true);
};

interface Sample {
  x: number;
  y: number;
  time: number;
}

const velocityOf = (samples: readonly Sample[], now: number) => {
  const [from, to] = samples;
  const elapsed = from && to ? to.time - from.time : 0;
  if (!from || !to || elapsed <= 0 || now - to.time > flickFreshness) {
    return { x: 0, y: 0 };
  }
  return { x: (to.x - from.x) / elapsed, y: (to.y - from.y) / elapsed };
};

const isFlickToward = (
  velocity: { x: number; y: number },
  own: { x: number; y: number },
  his: { x: number; y: number }
) => {
  const speed = Math.hypot(velocity.x, velocity.y);
  const toHim = { x: his.x - own.x, y: his.y - own.y };
  const distance = Math.hypot(toHim.x, toHim.y);
  if (speed <= flickSpeed || distance === 0) {
    return false;
  }
  const aim =
    (velocity.x * toHim.x + velocity.y * toHim.y) / (speed * distance);
  return aim > flickAim;
};

const letDrag = (slip: HTMLButtonElement) => {
  let start: { x: number; y: number } | undefined;
  let hasDragged = false;
  let samples: Sample[] = [];
  slip.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse") {
      start = { x: event.clientX, y: event.clientY };
      hasDragged = false;
      samples = [];
      slip.setPointerCapture(event.pointerId);
    }
  });
  slip.addEventListener("pointermove", (event) => {
    if (!start || slip.disabled) {
      return;
    }
    const offset = { x: event.clientX - start.x, y: event.clientY - start.y };
    samples = [
      ...samples.slice(-1),
      { x: event.clientX, y: event.clientY, time: event.timeStamp },
    ];
    hasDragged ||= Math.hypot(offset.x, offset.y) > dragDistance;
    if (hasDragged) {
      hasHanded = true;
      moved.set(slip, offset);
      slip.style.transform = `translate(${offset.x}px, ${offset.y}px)`;
    }
  });
  slip.addEventListener("pointerup", (event) => {
    start = undefined;
    if (!hasDragged) {
      return;
    }
    const own = centerOf(slip);
    const his = centerOf(host);
    const isClose =
      Math.hypot(own.x - his.x, own.y - his.y) < his.width * catchReach;
    if (
      isClose ||
      isFlickToward(velocityOf(samples, event.timeStamp), own, his)
    ) {
      hand(slip);
    } else {
      const offset = moved.get(slip) ?? { x: 0, y: 0 };
      moved.delete(slip);
      animate(slip, { x: [offset.x, 0], y: [offset.y, 0] }, springs.settle);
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
  listen(window, "resize", () => frame.postRender(refit));
  window.setTimeout(() => {
    const [first] = slips;
    if (first && !hasHanded && !desk.inert) {
      hand(first);
    }
  }, firstHandMilliseconds);
};
