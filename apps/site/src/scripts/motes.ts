import { animate } from "motion";
import type { AnimationPlaybackControls } from "motion";

import { whenActive } from "./watch";

const moteCount = 16;

const scatter = (index: number, step: number) => (index * step) % 1;

const createMote = (index: number) => {
  const mote = document.createElement("i");
  mote.className = "mote";
  mote.style.insetInlineStart = `${4 + scatter(index, 0.618) * 92}%`;
  mote.style.insetBlockStart = `${18 + scatter(index, 0.377) * 74}%`;
  mote.style.scale = String(0.5 + scatter(index, 0.271) * 0.9);
  return mote;
};

const drift = (mote: HTMLElement, index: number) => {
  const sideways = 24 + scatter(index, 0.733) * 46;
  const rise = 50 + scatter(index, 0.457) * 90;
  return animate(
    mote,
    {
      opacity: [0, 0.9, 0.5, 0],
      transform: [
        "translate(0px, 0px)",
        `translate(${sideways}px, ${-rise * 0.4}px)`,
        `translate(${sideways * 0.3}px, ${-rise * 0.75}px)`,
        `translate(${sideways * 0.8}px, ${-rise}px)`,
      ],
    },
    {
      duration: 6 + scatter(index, 0.519) * 5,
      delay: -scatter(index, 0.891) * 9,
      ease: "easeInOut",
      repeat: Number.POSITIVE_INFINITY,
    }
  );
};

export const startMotes = (scene: HTMLElement) => {
  const motes = Array.from({ length: moteCount }, (_, index) =>
    createMote(index)
  );
  scene.prepend(...motes);
  let drifting: AnimationPlaybackControls[] = [];
  whenActive(scene, (active) => {
    if (active) {
      drifting = motes.map(drift);
      return;
    }
    for (const animation of drifting) {
      animation.cancel();
    }
    drifting = [];
  });
};
