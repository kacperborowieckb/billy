import { animate } from "motion";
import type { AnimationPlaybackControls } from "motion";

import { billyIn, startBillys } from "../billy/billy";
import { paintings } from "../landscape/paintings";
import { startMasthead } from "../scripts/masthead";
import { startNight } from "../scripts/night";
import { bringToLife } from "../scripts/scenery";
import { isReduced, whenActive } from "../scripts/watch";
import { find, findAll, onScroll, unit } from "../world/scenes";
import { createFlow } from "./flow";
import { proofs } from "./quiet-story";
import { startShow } from "./show";
import { talks } from "./talks";

const proofSeconds = 6;
const flightSeconds = 0.6;
const dayPlaces = ["river", "lake", "meadow", "pines", "night"] as const;

startMasthead();
startBillys();
startNight();

const press = (buttons: readonly HTMLElement[], current: number) => {
  for (const [index, button] of buttons.entries()) {
    button.setAttribute("aria-pressed", String(index === current));
    button.classList.toggle("is-on", index === current);
  }
};

const startHero = () => {
  const open = find("[data-open]");
  const host = find("[data-host]");
  const picks = findAll<HTMLButtonElement>("[data-pick]");
  const flowTo = createFlow(
    find("[data-picture]"),
    talks.map(({ place }) => place)
  );
  const billy = billyIn(host);

  const flyToBilly = (pick: HTMLElement) => {
    const from = pick.getBoundingClientRect();
    const to = host.getBoundingClientRect();
    const copy = pick.cloneNode(true) as HTMLElement;
    copy.inert = true;
    Object.assign(copy.style, {
      position: "fixed",
      zIndex: "20",
      insetBlockStart: `${from.top}px`,
      insetInlineStart: `${from.left}px`,
      inlineSize: `${from.width}px`,
      margin: "0",
    });
    pick.parentElement?.append(copy);
    const flight = animate(
      copy,
      {
        x: to.left + to.width / 2 - from.left - from.width / 2,
        y: to.top + to.height / 2 - from.top - from.height / 2,
        scale: 0.2,
        rotate: 8,
        opacity: [1, 1, 0],
      },
      { duration: flightSeconds, ease: [0.45, 0, 0.7, 0.7] }
    );
    return flight.then(() => copy.remove());
  };

  const play = startShow({
    host: open,
    phone: find(".phone", open),
    onTalk: (index) => {
      flowTo(index);
      press(picks, index);
      billy?.play("hop");
    },
  });
  for (const [index, pick] of picks.entries()) {
    pick.addEventListener("click", async () => {
      if (!isReduced()) {
        await flyToBilly(pick);
      }
      play(index);
    });
  }
};

const startNever = () => {
  if (isReduced()) {
    return;
  }
  const things = findAll("[data-thing]");
  const eraser = find("[data-eraser]");
  onScroll(() => {
    const line = window.innerHeight * 0.66;
    let current = -1;
    for (const [index, thing] of things.entries()) {
      const { top, height } = thing.getBoundingClientRect();
      const struck = unit((line - top) / (height * 1.15));
      thing.style.setProperty("--struck", String(struck));
      current = struck > 0 ? index : current;
    }
    const thing = things[current];
    const text = thing?.firstElementChild;
    if (!thing || !(text instanceof HTMLElement)) {
      eraser.style.opacity = "0";
      return;
    }
    const struck = Number(thing.style.getPropertyValue("--struck"));
    const x = Math.min(
      text.offsetLeft + text.offsetWidth * struck,
      (eraser.parentElement?.clientWidth ?? 0) - eraser.offsetWidth
    );
    const y =
      thing.offsetTop + thing.offsetHeight / 2 - eraser.offsetHeight * 0.62;
    eraser.style.opacity = "1";
    eraser.style.transform = `translate(${x}px, ${y}px)`;
  });
};

const startProof = () => {
  const section = find("[data-proof]");
  const rows = findAll<HTMLButtonElement>("[data-row]");
  const exchanges = findAll("[data-exchange]");
  const flowTo = createFlow(
    find("[data-proof-picture]"),
    proofs.map(({ place }) => place)
  );
  let current = 0;
  let timer: AnimationPlaybackControls | undefined;

  const fill = (index: number, share: number) =>
    rows[index]?.style.setProperty("--progress", String(share));

  const show = (index: number) => {
    timer?.stop();
    fill(current, 0);
    current = index;
    flowTo(index);
    press(rows, index);
    for (const [order, exchange] of exchanges.entries()) {
      exchange.classList.toggle("is-on", order === index);
    }
  };
  const count = () => {
    timer?.stop();
    timer = animate(0, 1, {
      duration: proofSeconds,
      ease: "linear",
      onUpdate: (share) => fill(current, share),
      onComplete: () => {
        show((current + 1) % rows.length);
        count();
      },
    });
  };
  for (const [index, row] of rows.entries()) {
    row.addEventListener("click", () => {
      show(index);
      fill(index, 1);
    });
  }
  whenActive(section, (active) => {
    if (active) {
      count();
    } else {
      timer?.stop();
    }
  });
};

const startThursday = async () => {
  if (isReduced()) {
    return;
  }
  const section = find("[data-thursday]");
  const sky = find("[data-sky]");
  const hour = find("[data-hour]");
  const notices = findAll("[data-notice]");
  const minutes = notices.map((notice) => {
    const [hours = 0, rest = 0] = (find("time", notice).textContent ?? "")
      .split(":")
      .map(Number);
    return hours * 60 + rest;
  });
  const last = notices.length - 1;
  let sun: ((course: number) => void) | undefined;

  const place = () => {
    const { top } = section.getBoundingClientRect();
    const viewport = window.innerHeight;
    const raw = -top / (viewport * 0.7);
    const step = Math.max(0, Math.min(last, raw));
    const index = Math.min(Math.floor(step), last - 1);
    const turn = unit((step - index - 0.35) / 0.5);
    const share = turn * turn * (3 - 2 * turn);
    const course = index + share;
    const minute =
      (minutes[index] ?? 0) +
      ((minutes[index + 1] ?? 0) - (minutes[index] ?? 0)) * share;
    hour.textContent = `${Math.floor(minute / 60)}:${String(Math.floor(minute % 60)).padStart(2, "0")}`;
    section.style.setProperty("--inset", `${unit(top / viewport) * 44}px`);
    for (const [order, notice] of notices.entries()) {
      const age = course - order;
      const coming = unit(age + 1);
      const behind = Math.max(0, age);
      notice.style.opacity = String(unit(coming * 5) * unit(3 - behind));
      notice.style.transform = `translateY(${(1 - coming) * 260 - behind * 15}px) scale(${1 - behind * 0.055})`;
    }
    const night = unit((course - last + 0.75) * 2);
    section.style.setProperty("--night", String(night));
    section.style.setProperty(
      "--ink",
      night > 0.5 ? "var(--color-on-night)" : "var(--color-forest-ink)"
    );
    sun?.(course);
  };
  onScroll(place);
  const landscape = await bringToLife(sky, {
    paintings: dayPlaces.map((name) => paintings[name]),
  });
  if (landscape) {
    sky.classList.add("is-living");
    sun = (course) => {
      landscape.position.set(course);
    };
    place();
  }
};

const startYes = () => {
  const button = find<HTMLButtonElement>("[data-agree]");
  const billy = billyIn(find("[data-nodder]"));
  button.addEventListener("click", () => {
    button.textContent = "Thank you";
    button.disabled = true;
    billy?.holdStar(true);
    billy?.play("hop");
  });
};

startHero();
startNever();
startProof();
startThursday();
startYes();
