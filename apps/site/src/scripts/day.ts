import { scroll, springValue, transform } from "motion";

import type { Landscape } from "../landscape/landscape";
import { paintings } from "../landscape/paintings";
import { createClock } from "./clock";
import { all, stagedQuery, whileMatches } from "./media";
import { bringToLife } from "./scenery";
import { createSegments } from "./segments";
import { springs } from "./springs";

const sunSize = 34;
const lastChapter = 2;
const bleedCloses = 0.15;

const positionAt = transform(
  [0, 0.25, 0.42, 0.6, 0.77, 1],
  [0, 0, 1, 1, lastChapter, lastChapter]
);
const sunTimes = [0, 0.16, 0.45, 0.62, 0.78, 1];
const sunAcross = transform(sunTimes, [0.9, 0.86, 0.68, 0.5, 0.3, 0.22]);
const sunDown = transform(sunTimes, [0.37, 0.22, 0.17, 0.2, 0.25, 0.28]);
const duskAt = transform([0.5, 0.9], [0, 1]);
const chapterStops = [0.12, 0.51, 0.9];

interface Card {
  words: HTMLElement;
  window: HTMLElement;
  article: HTMLElement;
}

const placeCard = ({ article, words, window: pane }: Card, away: number) => {
  const distance = Math.abs(away);
  const gone = distance >= 0.5;
  article.style.visibility = gone ? "hidden" : "visible";
  if (gone) {
    return;
  }
  const opacity = String(transform(distance, [0.12, 0.46], [1, 0]));
  const shift = transform(distance, [0, 0.5], [0, 28]) * Math.sign(away);
  for (const part of [words, pane]) {
    part.style.opacity = opacity;
    part.style.transform = `translateY(${shift}px)`;
  }
};

const clearCard = ({ article, words, window: pane }: Card) => {
  article.style.visibility = "";
  for (const part of [words, pane]) {
    part.style.opacity = "";
    part.style.transform = "";
  }
};

const openStage = (day: HTMLElement, stage: HTMLElement) => {
  let closedBefore = 1;
  let closedAfter = 0;
  const frameStage = () => {
    const closed = Math.max(closedBefore, closedAfter);
    const bleed = Math.max(0, 1 - closed / bleedCloses);
    const edge = (name: string) =>
      `calc(${closed * 9}% - var(--bleed-${name}) * ${bleed})`;
    stage.style.clipPath = `inset(${edge("above")} ${closed * 5}% ${edge("below")} round ${closed * 32}px)`;
  };
  return all(
    scroll(
      (progress: number) => {
        closedBefore = 1 - progress;
        frameStage();
      },
      { target: day, offset: ["start 0.9", "start start"] }
    ),
    scroll(
      (progress: number) => {
        closedAfter = progress;
        frameStage();
      },
      { target: day, offset: ["end end", "end 0.35"] }
    ),
    () => {
      stage.style.clipPath = "";
    }
  );
};

export const startDay = (
  day: HTMLElement,
  stage: HTMLElement,
  onChapter: (chapter?: number) => void
) => {
  const clock = stage.querySelector<HTMLElement>("[data-clock]");
  const hours = [...stage.querySelectorAll<HTMLButtonElement>("[data-hour]")];
  const cards = [...stage.querySelectorAll<HTMLElement>("article")].flatMap(
    (article): Card[] => {
      const words = article.querySelector<HTMLElement>("[data-words]");
      const pane = article.querySelector<HTMLElement>(".win");
      return words && pane ? [{ article, words, window: pane }] : [];
    }
  );
  const canvas = stage.querySelector<HTMLElement>("[data-landscape]");
  if (!(clock && canvas) || !("WebGL2RenderingContext" in window)) {
    return;
  }
  const onCanvas = (down: number) =>
    (down * stage.clientHeight - canvas.offsetTop) / canvas.clientHeight;
  const showTime = createClock(clock);
  const hourList = hours[0]?.parentElement;
  const pickHour = hourList && createSegments(hourList);
  let landscape: Landscape | undefined;

  const jump = (index: number) => {
    const { top, height } = day.getBoundingClientRect();
    const track = height - window.innerHeight;
    window.scrollTo({
      top: window.scrollY + top + track * (chapterStops[index] ?? 0),
    });
  };
  for (const [index, hour] of hours.entries()) {
    hour.addEventListener("click", () => jump(index));
  }

  let refresh: (() => void) | undefined;
  const leaveStage = whileMatches(stagedQuery, () => {
    day.classList.add("is-staged");
    const progress = springValue<number>(0, springs.scroll);
    let chapter: number | undefined;

    const render = () => {
      const now = progress.get();
      const position = positionAt(now);
      landscape?.position.set(position);
      landscape?.sunX.set(sunAcross(now));
      landscape?.sunY.set(onCanvas(sunDown(now)));
      landscape?.sunRadius.set(sunSize);
      landscape?.dusk.set(duskAt(now));
      for (const [index, card] of cards.entries()) {
        placeCard(card, index - position);
      }
      const nearest = Math.round(position);
      if (nearest !== chapter) {
        chapter = nearest;
        onChapter(nearest);
        for (const [index, hour] of hours.entries()) {
          hour.setAttribute("aria-pressed", String(index === nearest));
        }
        pickHour?.(hours[nearest]);
        showTime(hours[nearest]?.dataset.hour ?? "");
      }
    };

    refresh = render;
    render();
    return all(
      openStage(day, stage),
      scroll((value: number) => progress.set(value), {
        target: day,
        offset: ["start start", "end end"],
      }),
      progress.on("change", render),
      () => {
        day.classList.remove("is-staged");
        refresh = undefined;
        for (const card of cards) {
          clearCard(card);
        }
        onChapter();
      }
    );
  });

  const paintTheStage = async () => {
    try {
      landscape = await bringToLife(stage, {
        paintings: [paintings.lake, paintings.meadow, paintings.pines],
      });
    } catch {
      landscape = undefined;
    }
    if (landscape) {
      refresh?.();
    } else {
      leaveStage();
    }
  };
  paintTheStage();
};
