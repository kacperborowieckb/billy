import { createChat } from "../scripts/chat";
import { isReduced } from "../scripts/watch";
import { find } from "./scenes";
import type { Stop } from "./story";

export const createTalk = (host: HTMLElement) => {
  const chat = createChat(find("[data-thread]", host), false);
  return async ({ opening, script }: Stop) => {
    if (isReduced()) {
      chat.showFinished([...opening, ...script]);
    } else {
      await chat.play(script, opening);
    }
  };
};
