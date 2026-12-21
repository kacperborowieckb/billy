import { createChat } from "../scripts/chat";
import { isReduced } from "../scripts/watch";
import { find } from "../world/scenes";
import type { Talk } from "./talks";

export const createTalker = (phone: HTMLElement) => {
  const chat = createChat(find("[data-thread]", phone));
  const clock = find(".phone-status span", phone);
  return {
    rest({ clock: time, opening }: Talk) {
      clock.textContent = time;
      chat.showFinished(opening);
    },
    finish({ clock: time, opening, script }: Talk) {
      chat.stop();
      clock.textContent = time;
      chat.showFinished([...opening, ...script]);
    },
    async play(talk: Talk) {
      if (isReduced()) {
        this.finish(talk);
        return;
      }
      clock.textContent = talk.clock;
      await chat.play(talk.script, talk.opening);
    },
  };
};
