import { frame } from "motion";

import { billyIn } from "../../billy/billy";
import { paintings } from "../../landscape/paintings";
import type { Painting } from "../../landscape/paintings";
import { createChat } from "../../scripts/chat";
import { choose, stackOf } from "../../scripts/markup";
import type { Step } from "../../scripts/markup";
import { bringToLife } from "../../scripts/scenery";
import { isReduced } from "../../scripts/watch";
import { errands } from "../errands";
import { startGlide } from "../glide";
import { catchUp } from "../pace";
import { questions } from "../questions";
import { find, findAll, onScroll, unit } from "../scenes";
import { replies } from "./week";

const flowStarts = 0.95;
const flowEnds = 0.4;
const rowEnters = "0px 0px -12% 0px";
const thinkingMilliseconds = 1300;
const answeringMilliseconds = 700;

type Billy = ReturnType<typeof billyIn>;

const startView = (billy: Billy) => {
  const view = find("[data-view]");
  const moments = findAll("[data-moment]");
  const names = (view.dataset.paintings ?? "").split(
    " "
  ) as (keyof typeof paintings)[];
  const painted: Painting[] = names.map((name) => paintings[name]);
  let goal = 0;
  let place = 0;
  let nearest = 0;

  onScroll(() => {
    const height = window.innerHeight;
    goal = moments
      .map((moment) => moment.getBoundingClientRect().top / height)
      .reduce(
        (sum, top) => sum + unit((flowStarts - top) / (flowStarts - flowEnds)),
        0
      );
    if (Math.round(goal) !== nearest) {
      nearest = Math.round(goal);
      view.dataset.place = painted[nearest]?.name ?? "river";
      billy?.play("hop");
    }
  });

  const flow = async () => {
    const landscape = await bringToLife(view, { paintings: painted });
    if (!landscape) {
      return;
    }
    view.classList.add("is-living");
    frame.update(({ delta }) => {
      place += isReduced() ? goal - place : catchUp(goal - place, delta);
      landscape.position.set(place);
    }, true);
  };
  flow();
};

interface Talk {
  box: HTMLElement;
  greeting: readonly string[];
  scriptOf: (id: string) => readonly Step[];
}

const startTalk = (billy: Billy, { box, greeting, scriptOf }: Talk) => {
  const chat = createChat(find("[data-thread]", box), false);
  const wishes = findAll<HTMLButtonElement>("[data-wish]", box);
  let latest = "";
  chat.showFinished(greeting.map((him) => ({ him })));

  const send = async (id: string) => {
    latest = id;
    for (const wish of wishes) {
      wish.setAttribute("aria-pressed", String(wish.dataset.wish === id));
    }
    billy?.work(true);
    await chat.play(scriptOf(id));
    if (latest === id) {
      billy?.work(false);
      billy?.play("hop");
    }
  };

  for (const wish of wishes) {
    wish.addEventListener("click", () => send(wish.dataset.wish ?? ""));
  }
};

const errandScript = (id: string): readonly Step[] => {
  const errand = errands.find((one) => one.id === id);
  return errand
    ? [
        { you: errand.ask },
        { typing: thinkingMilliseconds },
        { him: { text: replies[id] ?? "", rich: errand.thing } },
      ]
    : [];
};

const answerScript = (id: string): readonly Step[] => {
  const question = questions.find((one) => one.id === id);
  return question
    ? [
        { you: question.ask },
        { typing: answeringMilliseconds },
        { him: question.answer },
      ]
    : [];
};

const startRows = () => {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) {
          target.classList.add("is-here");
          observer.unobserve(target);
        }
      }
    },
    { rootMargin: rowEnters }
  );
  for (const row of findAll("[data-row]")) {
    observer.observe(row);
  }
};

const startAnswers = (billy: Billy) => {
  for (const moment of findAll("[data-answers]")) {
    const answers: Record<string, string> = JSON.parse(
      moment.dataset.answers ?? "{}"
    );
    moment.addEventListener("click", ({ target }) => {
      const button =
        target instanceof Element &&
        target.closest<HTMLElement>("[data-press]");
      if (!button) {
        return;
      }
      choose(button);
      find("[data-answer-row]", moment).innerHTML = stackOf({
        text: answers[button.dataset.outcome ?? ""] ?? "",
      });
      billy?.play("hop");
    });
  }
};

export const startWindow = () => {
  const billy = billyIn(find("[data-billy]", find("[data-guest]")));
  startGlide();
  startView(billy);
  startTalk(billy, {
    box: find("[data-try]"),
    greeting: [
      "Good morning. The rain stops at ten, and your parcel comes before noon.",
      "What else is on your mind?",
    ],
    scriptOf: errandScript,
  });
  startTalk(billy, {
    box: find("[data-faq]"),
    greeting: ["I am here. What do you want to know?"],
    scriptOf: answerScript,
  });
  startRows();
  startAnswers(billy);
};
