import { runningUpdateText } from "../page-update.ts";
import type { PageUpdateState } from "../page-update.ts";

export const updateNotStartedProblem =
  "The Update did not start. Try again later.";

const wordsOf = ({ status, problem = "" }: PageUpdateState) =>
  status === "running" ? runningUpdateText : problem;

export const updateBarOf = (
  first: PageUpdateState,
  startUpdate: () => Promise<PageUpdateState>
) => {
  const bar = document.createElement("footer");
  const words = document.createElement("p");
  words.setAttribute("role", "status");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Update";
  const show = (state: PageUpdateState) => {
    words.textContent = wordsOf(state);
    button.disabled = state.status === "running";
  };
  const update = async () => {
    show({ status: "running" });
    try {
      show(await startUpdate());
    } catch {
      show({ status: "ready", problem: updateNotStartedProblem });
    }
  };
  button.addEventListener("click", () => {
    void update();
  });
  bar.append(words, button);
  show(first);
  return bar;
};
