import { animate } from "motion";

import { choose } from "../scripts/markup";
import { springs } from "../scripts/springs";
import { isReduced } from "../scripts/watch";
import { find } from "./scenes";

const afterTheCardFolds = 0.35;
const hisWords: Record<string, string> = {
  Approved: "Paid. The receipt is in your email.",
  Rejected: "Not paid. I will ask again tonight.",
};

export const startQuestion = () => {
  const question = find("[data-question]");
  const hisWord = find("[data-his-word]", question);
  const actions = find(".chat-actions", question);
  question.addEventListener("click", ({ target }) => {
    const button =
      target instanceof Element && target.closest<HTMLElement>("[data-press]");
    if (!button) {
      return;
    }
    question.style.minBlockSize = `${question.offsetHeight}px`;
    choose(button);
    actions.inert = true;
    question.focus({ preventScroll: true });
    hisWord.textContent = hisWords[button.dataset.outcome ?? ""] ?? "";
    if (!isReduced()) {
      animate(
        hisWord,
        { opacity: [0, 1], y: [12, 0] },
        { ...springs.settle, delay: afterTheCardFolds }
      );
    }
  });
};
