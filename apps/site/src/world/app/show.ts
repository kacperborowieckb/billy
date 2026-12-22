import type { Billy } from "../../billy/billy";
import { createChat } from "../../scripts/chat";
import type { Step } from "../../scripts/markup";
import { inSequence, wait } from "../../scripts/timing";
import { isReduced, whenActive } from "../../scripts/watch";
import { find, findAll } from "../scenes";
import {
  booked,
  evening,
  farewell,
  go,
  invitation,
  morning,
  morningThanks,
  pastOf,
  question,
  replyTo,
  scenes,
  search,
  wish,
} from "./day";
import type { Answer, SceneId, ThingId } from "./day";

const patienceMilliseconds = 4200;
const turnMilliseconds = 520;
const turnEasing = "cubic-bezier(0.77, 0, 0.175, 1)";

type Beat = () => unknown;

const indexOf = (id: SceneId) => scenes.findIndex((scene) => scene.id === id);

const thingOf = (id: SceneId) => scenes[indexOf(id)]?.thing;

const createTouch = (stage: HTMLElement) => {
  const finger = find("[data-touch]", stage);
  return async (target: HTMLElement, across = 0.5) => {
    const { left, top } = stage.getBoundingClientRect();
    const spot = target.getBoundingClientRect();
    finger.style.left = `${spot.left - left + spot.width * across}px`;
    finger.style.top = `${spot.top - top + spot.height / 2}px`;
    finger.classList.add("is-near");
    await wait(320);
    finger.classList.add("is-down");
    target.classList.add("is-pressed");
    await wait(170);
    finger.classList.remove("is-near", "is-down");
    target.classList.remove("is-pressed");
  };
};

const createCall = (stage: HTMLElement) => {
  const face = find("[data-seconds]", stage);
  let seconds = 0;
  let timer = 0;
  const show = () => {
    face.textContent = `0:${String(seconds % 60).padStart(2, "0")}`;
  };
  return {
    start() {
      stage.classList.add("is-calling");
      timer = window.setInterval(() => {
        seconds += 1;
        show();
      }, 1000);
    },
    hold(length: number) {
      seconds = length;
      show();
      stage.classList.add("is-calling");
    },
    end() {
      window.clearInterval(timer);
      seconds = 0;
      stage.classList.remove("is-calling");
    },
  };
};

export const createShow = (stage: HTMLElement, billy: Billy | undefined) => {
  const thread = find("[data-thread]", stage);
  const clock = find("[data-clock]", stage);
  const notice = find("[data-notice]", stage);
  const things = findAll("[data-thing]", stage);
  const chat = createChat(thread);
  const touch = createTouch(stage);
  const call = createCall(stage);
  let current: SceneId | undefined;
  let run = 0;
  let isActive = false;
  let isFinished = false;
  let answer: Answer = "Approve";
  let hear: ((given: Answer) => void) | undefined;

  const thingNamed = (id: ThingId) =>
    things.find(({ dataset }) => dataset.thing === id);

  const showThing = (id?: ThingId) => {
    for (const thing of things) {
      thing.classList.toggle("is-here", thing.dataset.thing === id);
    }
  };

  const makeRoomFor = (id?: ThingId) =>
    stage.classList.toggle("has-thing", Boolean(id));

  const settle = (id: ThingId, settled = true) =>
    thingNamed(id)?.classList.toggle("is-settled", settled);

  const work = async (script: readonly Step[]) => {
    billy?.work(true);
    await chat.carryOn(script);
    billy?.work(false);
  };

  const askTheVisitor = async () => {
    stage.classList.add("is-asking");
    const { promise, resolve } = Promise.withResolvers<Answer | undefined>();
    hear = resolve;
    const given = await Promise.race([promise, wait(patienceMilliseconds)]);
    hear = undefined;
    stage.classList.remove("is-asking");
    return given;
  };

  const pressApprove = () => {
    const button = findAll('[data-press="Approve"]', thread).at(-1);
    return button && touch(button);
  };

  const decide = async (live: () => boolean) => {
    const given = await askTheVisitor();
    if (!live()) {
      return;
    }
    answer = given ?? "Approve";
    if (!given) {
      await pressApprove();
    }
    if (!live()) {
      return;
    }
    settle("costs", answer === "Approve");
    await chat.carryOn([{ press: answer }]);
  };

  const unlock = () => stage.classList.remove("is-locked");

  const beatsOf = (id: SceneId, live: () => boolean): readonly Beat[] =>
    ({
      train: [
        () => wait(700),
        () => {
          notice.classList.add("is-here");
          billy?.play("wave");
        },
        () => wait(2300),
        () => {
          chat.showFinished(morning);
          return touch(notice, 0.72);
        },
        unlock,
        () => wait(700),
        () => chat.carryOn([{ open: true }]),
        () => {
          showThing("seat");
          billy?.play("hop");
        },
        () => wait(1500),
        () => chat.carryOn(morningThanks),
        () => billy?.play("wave"),
      ],
      yes: [
        () => showThing("costs"),
        () => chat.carryOn(question),
        () => decide(live),
        () => work(replyTo[answer]),
        () => billy?.play("hop"),
      ],
      trip: [
        () => chat.carryOn(wish),
        () => work(search.slice(0, 1)),
        () => {
          showThing("ticket");
          billy?.play("hop");
          return chat.carryOn(search.slice(1));
        },
        () => chat.carryOn(go),
        () => settle("ticket"),
        () => wait(500),
        () => chat.carryOn(booked),
        () => billy?.play("wave"),
      ],
      dad: [
        () => chat.carryOn(evening),
        () => call.start(),
        () => wait(900),
        () => chat.carryOn(farewell),
        () => billy?.play("wave"),
      ],
      faq: [() => chat.carryOn(invitation)],
    })[id];

  const finish = (id: SceneId) => {
    run += 1;
    chat.stop();
    unlock();
    billy?.work(false);
    chat.showFinished(pastOf(id, answer));
    const thing = thingOf(id);
    showThing(thing);
    makeRoomFor(thing);
    if (thing) {
      settle(thing, thing !== "costs" || answer === "Approve");
    }
    if (id === "dad") {
      call.hold(7);
    }
    isFinished = true;
  };

  const turnThePage = async (isForward: boolean) => {
    const away = thread.clientHeight * (isForward ? -1 : 1);
    await Promise.allSettled(
      [...thread.children].map(
        (row) =>
          row.animate([{ transform: `translateY(${away}px)` }], {
            duration: turnMilliseconds,
            easing: turnEasing,
            fill: "forwards",
          }).finished
      )
    );
  };

  const start = async (id: SceneId, previous?: SceneId) => {
    run += 1;
    const mine = run;
    const live = () => mine === run;
    const index = indexOf(id);
    const thing = thingOf(id);
    isFinished = false;
    chat.stop();
    call.end();
    billy?.work(false);
    if (index === 0) {
      showThing();
      notice.classList.remove("is-here");
      stage.classList.add("is-locked");
    } else {
      unlock();
      showThing();
      await turnThePage(!previous || indexOf(previous) < index);
    }
    if (!live()) {
      return;
    }
    chat.showFinished([]);
    makeRoomFor(thing);
    if (thing) {
      settle(thing, false);
    }
    await inSequence(beatsOf(id, live), (beat) =>
      live() ? beat() : undefined
    );
    if (live()) {
      isFinished = true;
    }
  };

  const enter = (id: SceneId) => {
    if (id === current) {
      return;
    }
    const previous = current;
    current = id;
    clock.textContent = scenes[indexOf(id)]?.clock ?? "";
    if (isReduced()) {
      call.end();
      finish(id);
    } else if (isActive) {
      start(id, previous);
    }
  };

  whenActive(stage, (active) => {
    isActive = active;
    if (!current) {
      return;
    }
    if (active) {
      if (!isFinished) {
        start(current);
      }
    } else if (isReduced()) {
      finish(current);
    } else {
      run += 1;
      chat.stop();
    }
  });

  stage.addEventListener("click", ({ target }) => {
    const button =
      target instanceof Element && target.closest<HTMLElement>("[data-press]");
    if (button) {
      hear?.(button.dataset.press === "Reject" ? "Reject" : "Approve");
    }
  });

  return {
    enter,
    async reply({ ask, answer: said }: { ask: string; answer: string }) {
      if (current !== "faq") {
        return;
      }
      run += 1;
      chat.stop();
      isFinished = true;
      await work([{ you: ask, after: 250 }, { typing: 800 }, { him: said }]);
      billy?.play("hop");
    },
  };
};
