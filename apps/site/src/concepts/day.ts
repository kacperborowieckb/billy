import { animate, scroll } from "motion";

import { billyIn, startBillys } from "../billy/billy";
import { paintings } from "../landscape/paintings";
import { createChat } from "../scripts/chat";
import { startMasthead } from "../scripts/masthead";
import { startNight } from "../scripts/night";
import { startReveals } from "../scripts/reveal";
import { isReduced, whenActive } from "../scripts/watch";
import { find, findAll, onScroll, paintBackdrop, unit } from "../world/scenes";
import { briefScript, dayLog } from "./day-story";
import type { Need } from "./day-story";

const sunRadius = 34;
const holdSeconds = 38 * 60 + 12;

const minutesOf = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
};
const clockOf = (total: number) =>
  `${Math.floor(total / 60)}:${String(Math.floor(total % 60)).padStart(2, "0")}`;

const stops = findAll("[data-stop]");
const times = stops.map(({ dataset }) => minutesOf(dataset.stop ?? ""));
const said = new Set<Need>();
let taps = 0;
let minute = times[0] ?? 0;

const arrivals = () =>
  stops.map((stop, index) =>
    index === 0
      ? 0
      : unit(1 - stop.getBoundingClientRect().top / window.innerHeight)
  );

const minuteNow = () =>
  arrivals().reduce(
    (now, arrived, index) =>
      now + arrived * ((times[index] ?? 0) - (times[index - 1] ?? 0)),
    times[0] ?? 0
  );

const isDone = ({ needs }: { needs?: Need }) => !needs || said.has(needs);

const writeTally = () => {
  minute = minuteNow();
  const done = dayLog.filter(
    (entry) => isDone(entry) && minutesOf(entry.time) <= minute + 0.5
  );
  find("[data-tally-time]").textContent = clockOf(minute);
  find("[data-tally-did]").textContent = String(done.length);
  find("[data-tally-taps]").textContent = String(taps);
  find("[data-did]").textContent = String(dayLog.filter(isDone).length);
  const { top } = find("#thursday").getBoundingClientRect();
  find("[data-tally]").classList.toggle(
    "is-done",
    top > window.innerHeight * 0.5 ||
      find("[data-receipt-day]").getBoundingClientRect().top <
        window.innerHeight * 0.7
  );
};

const agree = (need: Need) => {
  said.add(need);
  const entry = find(`[data-needs="${need}"]`);
  entry.classList.remove("is-waiting");
  find("span", entry).textContent = entry.dataset.done ?? "";
};

const onTap = (
  selector: string,
  respond: (button: HTMLButtonElement) => void
) => {
  const button = find<HTMLButtonElement>(selector);
  button.addEventListener("click", () => {
    taps += 1;
    button.disabled = true;
    respond(button);
    writeTally();
  });
};

const startBackdrop = () => {
  const sky = find("[data-sky]");
  const night = find("[data-night]");
  paintBackdrop(
    sky,
    [
      paintings.river,
      paintings.lake,
      paintings.cabin,
      paintings.meadow,
      paintings.pines,
    ],
    (landscape) => {
      const passed = arrivals()
        .slice(1, 5)
        .reduce((sum, arrived) => sum + arrived, 0);
      const course = passed / 4;
      landscape.position.set(passed);
      landscape.sunRadius.set(sunRadius * unit(passed));
      landscape.sunX.set(0.1 + course * 0.8);
      landscape.sunY.set(0.34 - Math.sin(course * Math.PI) * 0.2);
      landscape.dusk.set(course ** 3);
      sky.hidden = night.getBoundingClientRect().top < -window.innerHeight;
    }
  );
};

const startBrief = () => {
  const stand = find("[data-brief]");
  const chat = createChat(find("[data-thread]", stand));
  find(".phone-status span", stand).textContent = "8:00";
  let hasPlayed = false;
  chat.showFinished(isReduced() ? briefScript : []);
  whenActive(stand, (active) => {
    if (active && !hasPlayed) {
      hasPlayed = true;
      chat.play(briefScript);
    } else if (!active && hasPlayed) {
      chat.stop();
      chat.showFinished(briefScript);
    }
  });
};

const startCall = () => {
  if (isReduced()) {
    return;
  }
  const call = find("[data-call]");
  const timer = find("[data-timer]");
  const lines = findAll("[data-transcript] li");
  const scene = call.closest<HTMLElement>(".scene") ?? call;
  onScroll(() => {
    const { top } = scene.getBoundingClientRect();
    const heard = unit(0.75 - top / window.innerHeight);
    timer.textContent = clockOf(Math.round(heard * holdSeconds));
    for (const [index, line] of lines.entries()) {
      line.classList.toggle("is-unsaid", heard < 0.2 + index * 0.23);
    }
  });
};

const drawTheSpan = () => {
  if (isReduced()) {
    return;
  }
  const span = find(".thread-of-time");
  scroll(
    (progress: number) =>
      span.style.setProperty("--undrawn", String(1 - progress)),
    { target: span, offset: ["start 0.85", "start 0.4"] }
  );
};

onTap("[data-cancel]", (button) => {
  agree("cancel");
  find("[data-bills]").classList.add("is-cancelled");
  const sum = find("[data-bills-sum]");
  sum.textContent = button.dataset.year ?? "";
  find("[data-bills-unit]").textContent = "a year, back with you";
  button.textContent = "Cancelled";
  if (!isReduced()) {
    animate(sum, { opacity: [0, 1], y: [24, 0] }, { duration: 0.6 });
  }
});
onTap("[data-buy]", (button) => {
  agree("buy");
  button.textContent = "Paid. Collect it by 18:45";
});
onTap("[data-dad]", (button) => {
  button.textContent = "Calling Dad";
  find("[data-dad-said]").textContent =
    "Say hello from me. I will keep everything else quiet.";
  find("[data-you]").textContent = "You called your dad.";
  const friend = find(".dad-talk [data-billy]");
  billyIn(friend)?.play("wave");
});

startMasthead();
startBillys();
startBackdrop();
startBrief();
startCall();
drawTheSpan();
startNight();
startReveals();
onScroll(writeTally);
