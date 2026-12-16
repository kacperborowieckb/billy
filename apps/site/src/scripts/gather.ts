import { scroll, springValue, transform } from "motion";

import { billyIn } from "../billy/billy";
import { all, calmQuery, stagedQuery, whileMatches } from "./media";
import { splitWords } from "./reveal";
import { springs } from "./springs";

const firstLeaves = 0.097;
const lastArrives = 0.66;
const flight = 0.24;
const quietOpacity = 0.16;
const starAppears = 0.69;

interface Scrap {
  element: HTMLElement;
  leaves: number;
  arrives: number;
  awayX: number;
  awayY: number;
}

const bulgeAt = (progress: number, arrives: number) => {
  const since = progress - arrives;
  return since < -0.02 || since > 0.06
    ? 0
    : Math.sin(((since + 0.02) / 0.08) * Math.PI) * 0.13;
};

const centerOf = (element: HTMLElement) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2 };
};

export const startGather = () => {
  const track = document.querySelector<HTMLElement>("[data-gather]");
  const frame = track?.querySelector<HTMLElement>("[data-gather-frame]");
  const billy = track?.querySelector<HTMLElement>("[data-gather-billy]");
  const promise = track?.querySelector<HTMLElement>("[data-gather-promise]");
  const elements = [
    ...(track?.querySelectorAll<HTMLElement>("[data-scrap]") ?? []),
  ];
  if (!(track && frame && billy && promise)) {
    return;
  }
  const words = splitWords(promise, "promise-word");
  const character = billyIn(billy);
  const isStill = window.matchMedia(calmQuery);
  const restWithStar = () => character?.holdStar(isStill.matches);
  restWithStar();
  isStill.addEventListener("change", restWithStar);

  whileMatches(stagedQuery, () => {
    track.classList.add("is-staged");
    const progress = springValue<number>(0, springs.scroll);
    const spacing =
      (lastArrives - flight - firstLeaves) / (elements.length - 1);
    const scraps = elements.map((element, index): Scrap => {
      const leaves = firstLeaves + spacing * index;
      return {
        element,
        leaves,
        arrives: leaves + flight,
        awayX: 0,
        awayY: 0,
      };
    });

    const render = () => {
      const now = progress.get();
      let bulge = 0;
      let nearest = 0;
      let next: Scrap | undefined;
      for (const scrap of scraps) {
        const { element, leaves, arrives, awayX, awayY } = scrap;
        const flown = transform(now, [leaves, arrives], [0, 1]);
        const pull = flown * flown * (3 - 2 * flown);
        const curl = Math.sin(flown * Math.PI) * 70 * Math.sign(awayY || 1);
        const scale = transform(flown, [0, 0.5, 1], [1, 0.86, 0.12]);
        element.style.opacity = String(transform(flown, [0.82, 1], [1, 0]));
        element.style.transform = `translate(${awayX * pull + curl}px, ${awayY * pull}px) rotate(${flown * 14 * Math.sign(awayX)}deg) scale(${scale})`;
        bulge += bulgeAt(now, arrives);
        if (flown > nearest && flown < 1) {
          nearest = flown;
          next = scrap;
        }
      }
      character?.watch(next && centerOf(next.element));
      character?.holdStar(now > starAppears);
      billy.style.transform = `scale(${1 + bulge}, ${1 - bulge * 0.55})`;
      const spoken =
        transform(now, [firstLeaves, lastArrives], [0, 1]) * words.length;
      for (const [index, word] of words.entries()) {
        word.style.opacity = String(
          transform(spoken - index, [0, 1], [quietOpacity, 1])
        );
      }
    };

    const measure = () => {
      const home = frame.getBoundingClientRect();
      const mouthX = billy.offsetLeft + billy.offsetWidth * 0.6;
      const mouthY = billy.offsetTop + billy.offsetHeight * 0.5;
      for (const scrap of scraps) {
        const { element } = scrap;
        scrap.awayX = mouthX - element.offsetLeft - element.offsetWidth / 2;
        scrap.awayY = mouthY - element.offsetTop - element.offsetHeight / 2;
      }
      if (home.width) {
        render();
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(frame);

    return all(
      scroll((value: number) => progress.set(value), {
        target: track,
        offset: ["start 0.35", "end end"],
      }),
      progress.on("change", render),
      () => {
        observer.disconnect();
        track.classList.remove("is-staged");
        billy.style.transform = "";
        character?.watch();
        for (const word of words) {
          word.style.opacity = "";
        }
      }
    );
  });
};
