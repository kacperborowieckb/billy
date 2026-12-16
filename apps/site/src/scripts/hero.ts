import { createChat } from "./chat";
import { today } from "./features";
import { isReduced, whenActive } from "./watch";

export const startHero = () => {
  const demo = document.querySelector<HTMLElement>("[data-hero-demo]");
  const thread = demo?.querySelector<HTMLElement>("[data-thread]");
  const replay = demo?.querySelector<HTMLButtonElement>("[data-replay]");
  const recall = today.find((feature) => feature.id === "recall");
  if (!(demo && thread && replay && recall)) {
    return;
  }

  const chat = createChat(thread);
  const script = [
    { stamp: "12 May" },
    {
      you: "Anna loved the green notebook and the ceramics class. Remember those for her birthday.",
    },
    { typing: 600 },
    { him: "Saved both ideas for Anna’s birthday.", after: 850 },
    { stamp: "Today 9:41" },
    ...recall.script,
  ];
  let timer: number | undefined;
  let played = false;
  const play = () => {
    window.clearTimeout(timer);
    played = true;
    chat.stop();
    chat.play(script);
  };

  replay.addEventListener("click", play);
  chat.showFinished(script);
  whenActive(demo, (active) => {
    replay.hidden = isReduced();
    window.clearTimeout(timer);
    if (!active) {
      chat.stop();
      chat.showFinished(script);
    } else if (!played) {
      timer = window.setTimeout(play, 1800);
    }
  });
};
