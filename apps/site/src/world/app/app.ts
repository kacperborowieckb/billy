import { frame } from "motion";

import { billyIn } from "../../billy/billy";
import { paintings } from "../../landscape/paintings";
import { bringToLife } from "../../scripts/scenery";
import { isReduced } from "../../scripts/watch";
import { startGlide } from "../glide";
import { catchUp } from "../pace";
import { questions } from "../questions";
import { find, findAll, onScroll, unit } from "../scenes";
import { scenes } from "./day";
import type { SceneId } from "./day";
import { createShow } from "./show";

const painted = [
  paintings.river,
  paintings.lake,
  paintings.meadow,
  paintings.pines,
];
const flowStarts = 0.95;
const flowEnds = 0.4;
const takesOver = 0.62;

const readingHeight = (stage: HTMLElement) => {
  const { top } = stage.getBoundingClientRect();
  const isBesideTheWords = stage.offsetWidth < window.innerWidth * 0.8;
  return isBesideTheWords ? window.innerHeight : Math.max(top, 1);
};

const startView = (stage: HTMLElement, change: (id: SceneId) => void) => {
  const beats = findAll("[data-beat]");
  let goal = 0;
  let place = 0;

  onScroll(() => {
    const height = readingHeight(stage);
    const tops = beats.map((beat) => beat.getBoundingClientRect().top / height);
    goal = Math.min(
      painted.length - 1,
      tops
        .slice(1)
        .reduce(
          (sum, top) =>
            sum + unit((flowStarts - top) / (flowStarts - flowEnds)),
          0
        )
    );
    stage.dataset.place = painted[Math.round(goal)]?.name;
    const reached = Math.max(
      0,
      tops.findLastIndex((top) => top < takesOver)
    );
    change(scenes[reached]?.id ?? "train");
  });

  const flow = async () => {
    const landscape = await bringToLife(stage, { paintings: painted });
    if (!landscape) {
      return;
    }
    stage.classList.add("is-living");
    frame.update(({ delta }) => {
      place += isReduced() ? goal - place : catchUp(goal - place, delta);
      landscape.position.set(place);
    }, true);
  };
  flow();
};

export const startApp = () => {
  const stage = find("[data-stage]");
  const show = createShow(stage, billyIn(find("[data-billy]", stage)));
  const buttons = findAll<HTMLButtonElement>("[data-ask]");
  const spoken = find("[data-spoken]");

  startGlide();
  startView(stage, show.enter);

  for (const button of buttons) {
    button.addEventListener("click", () => {
      const question = questions.find(({ id }) => id === button.dataset.ask);
      if (!question) {
        return;
      }
      for (const other of buttons) {
        other.setAttribute("aria-pressed", String(other === button));
      }
      spoken.textContent = question.answer;
      show.reply(question);
    });
  }
};
