// The hero valley: the light moves from dawn to day to dusk while Billy
// writes first, and his messages float beside him. It runs only while the hero
// is on screen, the tab is visible and motion is allowed (./watch.ts);
// otherwise it rests on the finished morning.
import { outfits } from "../art";
import { createChat } from "./chat";
import { scenes } from "./stories";
import { repeat } from "./timing";
import { isReduced, whenActive } from "./watch";
import { startWater } from "./water";

type Scene = (typeof scenes)[number];

const sunSize = 96;
const arcSamples = 24;
const belowHorizon = 0.1;

const sunDuration = (stage: HTMLElement) =>
  Number(
    getComputedStyle(stage)
      .getPropertyValue("--duration-sun")
      .trim()
      .replace("ms", "")
  ) || 0;

const sunTransform = (stage: HTMLElement, along: number) => {
  const box = stage.getBoundingClientRect();
  const x = (0.06 + 0.88 * along) * box.width - sunSize / 2;
  const height = Math.sin(Math.PI * along);
  const y = 24 + (1 - height) * (box.height - 300);
  return `translate(${x}px, ${y}px)`;
};

const arc = (stage: HTMLElement, from: number, to: number) =>
  Array.from({ length: arcSamples + 1 }, (_, k) => {
    const along = from + ((to - from) * k) / arcSamples;
    return {
      transform: sunTransform(stage, along),
      opacity: along < 0 || along > 1 ? 0 : 1,
    };
  });

const sunPath = (stage: HTMLElement, from: number, to: number) =>
  to > from
    ? arc(stage, from, to)
    : [...arc(stage, from, 1 + belowHorizon), ...arc(stage, -belowHorizon, to)];

const createSun = (stage: HTMLElement, sun: HTMLElement) => {
  let along = 0;
  let start = 0;
  let motion: Animation | undefined;

  const place = (to: number) => {
    along = to;
    motion?.cancel();
    motion = undefined;
    sun.style.transform = sunTransform(stage, to);
  };

  const moveTo = (to: number) => {
    if (to === along && motion) {
      motion.play();
      return;
    }
    const duration = sunDuration(stage);
    if (duration === 0 || to === along) {
      place(to);
      return;
    }
    const forward = to > along;
    const frames = sunPath(stage, along, to);
    start = along;
    place(to);
    const current = sun.animate(frames, {
      duration: forward ? duration : duration * 2,
      easing: forward ? "ease-in-out" : "linear",
    });
    motion = current;
    current.addEventListener("finish", () => {
      if (motion === current) {
        motion = undefined;
      }
    });
  };

  const hold = () => motion?.pause();

  const refit = () => {
    sun.style.transform = sunTransform(stage, along);
    if (motion?.effect instanceof KeyframeEffect) {
      motion.effect.setKeyframes(sunPath(stage, start, along));
    }
  };

  return { hold, moveTo, place, refit };
};

const startValleyWater = (stage: HTMLElement) => {
  const canvas = stage.querySelector<HTMLCanvasElement>("[data-water]");
  const sun = stage.querySelector<HTMLElement>("[data-sun]");
  if (!(canvas && sun) || isReduced()) {
    return Promise.resolve(null);
  }
  const local = (screenX: number) => {
    const box = stage.getBoundingClientRect();
    return ((screenX - box.left) * stage.offsetWidth) / box.width;
  };
  return startWater(canvas, stage, {
    sky: () => {
      const name = stage.querySelector<HTMLElement>(".sky.is-on")?.dataset.sky;
      return `--color-${name === "day" || !name ? "sky" : name}-low`;
    },
    sunX: () => {
      const box = sun.getBoundingClientRect();
      return local(box.left + box.width / 2);
    },
  });
};

export const startValley = () => {
  const stage = document.querySelector<HTMLElement>("[data-valley]");
  const thread = stage?.querySelector<HTMLElement>("[data-thread]");
  const sunElement = stage?.querySelector<HTMLElement>("[data-sun]");
  const say = stage?.querySelector<HTMLElement>("[data-say]");
  const clock = stage?.querySelector<HTMLElement>("[data-clock]");
  const outfit = stage?.querySelector<HTMLImageElement>("[data-outfit]");
  const skies = [...(stage?.querySelectorAll<HTMLElement>("[data-sky]") ?? [])];
  const [first] = scenes;
  if (!(stage && thread && sunElement && say && clock && outfit && first)) {
    return;
  }
  const chat = createChat(thread, false);
  const sun = createSun(stage, sunElement);
  let current: Scene = first;
  let loop = 0;
  // The greeting bubble changes a beat after the scene; the scene owns that
  // timer, so a stop or the next scene cancels it.
  let greeting = 0;

  const show = (scene: Scene, instant: boolean) => {
    current = scene;
    stage.dataset.sky = scene.sky;
    for (const sky of skies) {
      sky.classList.toggle("is-on", sky.dataset.sky === scene.sky);
    }
    if (instant) {
      sun.place(scene.sun);
    } else {
      sun.moveTo(scene.sun);
    }
    clock.textContent = scene.time;
    outfit.src = outfits[scene.outfit];
    window.clearTimeout(greeting);
    if (instant) {
      say.textContent = scene.say;
      say.classList.remove("is-out");
      return;
    }
    say.classList.add("is-out");
    greeting = window.setTimeout(() => {
      say.textContent = scene.say;
      say.classList.remove("is-out");
    }, 700);
  };

  // The resting picture: the finished morning.
  const rest = () => {
    loop += 1;
    sun.hold();
    window.clearTimeout(greeting);
    chat.stop();
    if (isReduced()) {
      show(first, true);
      chat.fill(first.script);
    } else {
      say.classList.remove("is-out");
    }
  };

  show(first, true);
  chat.fill(first.script);
  window.addEventListener("resize", sun.refit);

  const water = startValleyWater(stage);
  const hold = document.querySelector<HTMLButtonElement>("[data-hold]");
  hold?.addEventListener("click", () => {
    const held = hold.getAttribute("aria-pressed") !== "true";
    hold.setAttribute("aria-pressed", String(held));
    hold.setAttribute(
      "aria-label",
      held ? "Play the valley" : "Pause the valley"
    );
    stage.dataset.held = String(held);
    stage.dispatchEvent(new Event("holdchange"));
  });

  whenActive(stage, (active) => {
    water
      .then((surface) => surface?.setRunning(active))
      .catch(() => stage.classList.remove("has-water-gl"));
    if (!active) {
      rest();
      return;
    }
    loop += 1;
    const id = loop;
    const start = scenes.indexOf(current);
    repeat(
      () => id === loop,
      (turn) => {
        const scene = scenes[(start + turn) % scenes.length] ?? first;
        show(scene, false);
        return chat.play(scene.script);
      }
    );
  });
};
