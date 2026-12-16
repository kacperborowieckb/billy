import { animate } from "motion";

import { paintings } from "../landscape/paintings";
import { createChat } from "./chat";
import { today } from "./features";
import { bringToLife } from "./scenery";
import { createSegments } from "./segments";
import { conversations, earlier } from "./stories";
import { wait } from "./timing";
import { isReduced, whenActive } from "./watch";

const mistSeconds = 3;
const morningMist = 0.6;
const latestMistStart = 4000;
const readingMilliseconds = 1400;

const clearTheMist = async (hero: HTMLElement) => {
  const river = await bringToLife(hero, { paintings: [paintings.river] });
  if (river && performance.now() < latestMistStart) {
    river.mist.set(morningMist);
    animate(river.mist, 0, { duration: mistSeconds, ease: "easeInOut" });
  }
};

const scriptOf = (id: string) => {
  const script = today.find((feature) => feature.id === id)?.script ?? [];
  return id === "recall" ? [{ stamp: "Today 9:41" }, ...script] : script;
};

const startTalks = (demo: HTMLElement) => {
  const thread = demo.querySelector<HTMLElement>("[data-thread]");
  const buttons = [...demo.querySelectorAll<HTMLButtonElement>("[data-talk]")];
  const group = buttons[0]?.parentElement;
  if (!(thread && group)) {
    return;
  }
  const chat = createChat(thread);
  const pick = createSegments(group);
  let talk: string = conversations[0].id;
  let hasPlayed = false;

  const show = (id: string) => {
    talk = id;
    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.talk === id));
    }
    pick(buttons.find((button) => button.dataset.talk === id));
  };
  const play = () => {
    hasPlayed = true;
    chat.play(scriptOf(talk), earlier);
  };

  const choose = (event: Event) => {
    if (event.currentTarget instanceof HTMLElement) {
      show(event.currentTarget.dataset.talk ?? talk);
      play();
    }
  };

  for (const button of buttons) {
    button.addEventListener("click", choose);
  }
  show(talk);
  chat.showFinished(isReduced() ? [...earlier, ...scriptOf(talk)] : earlier);
  let isOnScreen = false;
  whenActive(demo, async (active) => {
    isOnScreen = active;
    if (!active) {
      chat.stop();
      if (hasPlayed || isReduced()) {
        chat.showFinished([...earlier, ...scriptOf(talk)]);
      }
      return;
    }
    if (!hasPlayed) {
      await wait(readingMilliseconds);
      if (isOnScreen && !hasPlayed) {
        play();
      }
    }
  });
};

export const startHero = () => {
  const hero = document.querySelector<HTMLElement>("[data-hero]");
  const demo = hero?.querySelector<HTMLElement>("[data-hero-demo]");
  if (!(hero && demo)) {
    return;
  }
  clearTheMist(hero);
  startTalks(demo);
};
