import { createChat } from "./chat";
import { today } from "./features";
import { startMotes } from "./motes";
import { soon } from "./soon";
import { earlier } from "./stories";
import { isReduced, whenActive } from "./watch";

const features = [...today, ...soon];

const partsOf = (section: HTMLElement) => {
  const thread = section.querySelector<HTMLElement>("[data-thread]");
  const panel = section.querySelector<HTMLElement>("[data-panel]");
  const replay = section.querySelector<HTMLButtonElement>("[data-replay]");
  const words = section.querySelector<HTMLElement>("[data-panel-words]");
  if (!(thread && panel && replay && words)) {
    return;
  }
  return {
    descriptions: [...section.querySelectorAll<HTMLElement>("[data-feature]")],
    panel,
    replay,
    steps: [...section.querySelectorAll<HTMLButtonElement>("[data-step]")],
    tabs: [
      ...section.querySelectorAll<HTMLButtonElement>(
        "[data-features] [role=tab]"
      ),
    ],
    thread,
    words,
  };
};

export const startExplorer = () => {
  const section = document.querySelector<HTMLElement>("[data-explorer]");
  const parts = section && partsOf(section);
  if (!parts) {
    return;
  }
  const { descriptions, panel, replay, steps, tabs, thread, words } = parts;
  startMotes(panel);
  const chat = createChat(thread);
  let current = 0;
  let active = false;

  const select = (index: number, play: boolean) => {
    const feature = features[index];
    const tab = tabs[index];
    if (!(feature && tab)) {
      return;
    }
    current = index;
    for (const [other, button] of tabs.entries()) {
      button.setAttribute("aria-selected", String(other === index));
      button.tabIndex = other === index ? 0 : -1;
    }
    for (const [other, description] of descriptions.entries()) {
      description.classList.toggle("is-picked", other === index);
    }
    words.setAttribute("aria-labelledby", tab.id);
    // Playback starts only while the section is active; otherwise the phone
    // shows the feature finished.
    if (play && active) {
      chat.play(feature.script, earlier);
    } else {
      chat.showFinished([...earlier, ...feature.script]);
    }
  };

  const neighbour = (step: number) =>
    (current + step + tabs.length) % tabs.length;

  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener("click", () => select(index, true));
    tab.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (step) {
        event.preventDefault();
        const next = neighbour(step);
        tabs[next]?.focus({ preventScroll: true });
        select(next, true);
      }
    });
  }
  for (const button of steps) {
    button.addEventListener("click", () =>
      select(neighbour(Number(button.dataset.step)), true)
    );
  }
  replay.addEventListener("click", () => select(current, true));
  select(0, false);

  // The first time the section is active the picked feature plays; when it
  // leaves the screen (or the tab hides) playback stops on what it showed.
  // Under reduced motion the phone shows the picked feature finished.
  let played = false;
  whenActive(section, (isActive) => {
    active = isActive;
    const feature = features[current];
    if (!isActive) {
      chat.stop();
      if (feature && isReduced()) {
        chat.showFinished([...earlier, ...feature.script]);
      }
      return;
    }
    if (feature && !played) {
      played = true;
      chat.play(feature.script, earlier);
    }
  });
};

export { features };
