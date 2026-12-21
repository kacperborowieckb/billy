import { animate, scroll, springValue } from "motion";

import { paintings } from "../landscape/paintings";
import {
  all,
  finePointerQuery,
  listen,
  movingQuery,
  whileMatches,
} from "./media";
import { bringToLife } from "./scenery";
import { springs } from "./springs";

const letterReach = 150;

const riseOverTheDay = (night: HTMLElement) => {
  whileMatches(movingQuery, () => {
    const curve = animate(
      night,
      {
        clipPath: [
          "ellipse(92% 100% at 50% 100%)",
          "ellipse(420% 100% at 50% 100%)",
        ],
      },
      { ease: "linear" }
    );
    const stop = scroll(curve, {
      target: night,
      offset: ["start end", "start start"],
    });
    return () => {
      stop();
      curve.cancel();
    };
  });
};

const wakeLetters = (line: HTMLElement, letters: readonly HTMLElement[]) => {
  const lifts = letters.map((letter) => {
    const lift = springValue<number>(0, springs.pointer);
    lift.on("change", (value) => {
      letter.style.transform = `translateY(${value * -0.13}em) scale(${1 + value * 0.06}, ${1 + value * 0.12})`;
    });
    return lift;
  });
  const rest = () => {
    for (const lift of lifts) {
      lift.set(0);
    }
  };
  whileMatches(finePointerQuery, () =>
    all(
      listen(line, "pointermove", (event) => {
        const { left } = line.getBoundingClientRect();
        for (const [index, letter] of letters.entries()) {
          const center = left + letter.offsetLeft - line.offsetLeft;
          const distance = Math.abs(
            event.clientX - center - letter.offsetWidth / 2
          );
          const near = Math.max(0, 1 - distance / letterReach);
          lifts[index]?.set(near * near * (3 - 2 * near));
        }
      }),
      listen(line, "pointerleave", rest),
      rest
    )
  );
};

const lightPainting = ({ dataset }: HTMLElement) =>
  dataset.painting === "pines" ? "pines" : "lake";

export const startNight = () => {
  const night = document.querySelector<HTMLElement>("[data-night]");
  const line = night?.querySelector<HTMLElement>("[data-letters]");
  if (!(night && line)) {
    return;
  }
  riseOverTheDay(night);
  wakeLetters(line, [...line.querySelectorAll<HTMLElement>("[data-letter]")]);
  const isNight = night.dataset.night !== "light";
  const painting = isNight ? paintings.night : paintings[lightPainting(night)];
  bringToLife(night, { paintings: [painting], isNight });
};
