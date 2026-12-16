import { animate, motionValue } from "motion";
import type { AnimationPlaybackControls } from "motion";

import { billyIn } from "../billy/billy";
import { enterEasing, springs } from "./springs";
import { isReduced } from "./watch";

const holdSeconds = 1.15;
const teaserReach = 0.34;

const copy = {
  ask: "I found a table for four on Friday at 19:30. Shall I book it?",
  hold: "Hold to say yes",
  booked: "Booked. I put it in your calendar.",
  undo: "Undo",
  undone: "Undone. The table is free again. Shall I book it after all?",
} as const;

const isHoldKey = (key: string) => key === " " || key === "Enter";

export const startYes = () => {
  const section = document.querySelector<HTMLElement>("[data-yes]");
  const scene = section?.querySelector<HTMLElement>("[data-yes-scene]");
  const billy = section?.querySelector<HTMLElement>("[data-yes-billy]");
  const ask = section?.querySelector<HTMLElement>("[data-yes-ask]");
  const button = section?.querySelector<HTMLButtonElement>("[data-hold]");
  const fill = section?.querySelector<HTMLElement>("[data-hold-fill]");
  const label = section?.querySelector<HTMLElement>("[data-hold-label]");
  if (!(section && scene && billy && ask && button && fill && label)) {
    return;
  }

  const character = billyIn(billy);
  const held = motionValue(0);
  const opened = motionValue(0);
  let isBooked = false;
  let isHolding = false;
  let holding: AnimationPlaybackControls | undefined;
  let opening: AnimationPlaybackControls | undefined;

  const paint = () => {
    const bounds = section.getBoundingClientRect();
    const target = button.getBoundingClientRect();
    const x = target.left - bounds.left + target.width / 2;
    const y = target.top - bounds.top + target.height / 2;
    const reach = Math.hypot(
      Math.max(x, bounds.width - x),
      Math.max(y, bounds.height - y)
    );
    const radius = Math.max(held.get() ** 1.6 * teaserReach, opened.get());
    scene.style.clipPath = `circle(${Math.max(0, radius) * reach}px at ${x}px ${y}px)`;
    fill.style.transform = `scaleX(${held.get()})`;
  };
  held.on("change", paint);
  opened.on("change", paint);

  const say = (message: string, action: string) => {
    label.textContent = action;
    ask.textContent = message;
    if (!isReduced()) {
      animate(
        ask,
        { opacity: [0, 1], transform: ["scale(0.96)", "scale(1)"] },
        springs.settle
      );
    }
  };

  const openTo = (value: number) => {
    opening?.stop();
    if (isReduced()) {
      opened.set(value);
      return;
    }
    opening = animate(opened, value, {
      duration: value ? 1.2 : 0.7,
      ease: value ? enterEasing : [0.77, 0, 0.175, 1],
    });
  };

  const book = () => {
    isBooked = true;
    isHolding = false;
    opened.set(held.get() ** 1.6 * teaserReach);
    held.jump(0);
    character?.holdStar(true);
    say(copy.booked, copy.undo);
    openTo(1);
  };

  const undo = () => {
    isBooked = false;
    character?.holdStar(false);
    say(copy.undone, copy.hold);
    openTo(0);
  };

  const press = () => {
    if (isBooked || isHolding) {
      return;
    }
    isHolding = true;
    holding?.stop();
    holding = animate(held, 1, {
      duration: holdSeconds * (1 - held.get()),
      ease: "linear",
      onComplete: book,
    });
  };

  const release = () => {
    if (!isHolding) {
      return;
    }
    isHolding = false;
    holding?.stop();
    holding = animate(held, 0, springs.settle);
  };

  let pressBegan: "asking" | "booked" | undefined;
  const startPress = () => {
    pressBegan = isBooked ? "booked" : "asking";
    if (!isReduced()) {
      press();
    }
  };

  button.addEventListener("pointerdown", (event) => {
    if (event.button === 0) {
      startPress();
    }
  });
  button.addEventListener("keydown", (event) => {
    if (!isHoldKey(event.key)) {
      return;
    }
    if (event.repeat) {
      event.preventDefault();
    } else {
      startPress();
    }
  });
  for (const name of [
    "pointerup",
    "pointerleave",
    "pointercancel",
    "blur",
    "keyup",
  ]) {
    button.addEventListener(name, release);
  }
  button.addEventListener("contextmenu", (event) => event.preventDefault());
  button.addEventListener("click", () => {
    const began = pressBegan;
    pressBegan = undefined;
    if (isBooked && began !== "asking") {
      undo();
    } else if (!isBooked && (began === undefined || isReduced())) {
      book();
    }
  });
};
