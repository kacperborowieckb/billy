import { updateNotStarted, wordsOfUpdate } from "../page-update.ts";
import type { PageUpdateState } from "../page-update.ts";

export const updateBarOf = (
  first: PageUpdateState,
  startUpdate: () => Promise<PageUpdateState>
) => {
  const bar = document.createElement("footer");
  bar.className = "update";
  const words = document.createElement("p");
  words.setAttribute("role", "status");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Update";
  const show = (state: PageUpdateState) => {
    words.textContent = wordsOfUpdate(state);
    button.disabled = state.status === "running";
  };
  const update = async () => {
    show({ status: "running" });
    try {
      show(await startUpdate());
    } catch {
      show(updateNotStarted);
    }
  };
  button.addEventListener("click", () => {
    void update();
  });
  bar.append(words, button);
  show(first);
  return bar;
};
