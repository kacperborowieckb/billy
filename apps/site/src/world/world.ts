import { frame } from "motion";

import { billyIn } from "../billy/billy";
import { paintings } from "../landscape/paintings";
import { bringToLife } from "../scripts/scenery";
import { isReduced } from "../scripts/watch";
import { startDesk } from "./desk";
import { createEdges } from "./edges";
import { startGlide } from "./glide";
import { createGround } from "./ground";
import type { GroundView } from "./ground";
import { find, findAll, unit } from "./scenes";
import { homeAgain, homeTurn, stepInViewports } from "./story";
import type { Stop } from "./story";
import { createTalk } from "./talk";
import { skies, stopsOf, versionNamed } from "./version";

type Color = GroundView["tint"];

const followRate = 6;
const strollShare = 0.22;
const floatHeight = 7;
const floatTurns = 95;
const waveStart = 1.12;
const waveEnd = -0.12;
const inkReach = 240;
const softEdge = 40;
const minutesToTheFinale = 45;
const version = versionNamed(document.documentElement.dataset.version);
const stops = stopsOf(version);
const last = stops.length;
const finale = last + 1;
const tints: Record<Stop["sky"], Color> = {
  river: [1, 0.98, 0.95],
  lake: [1, 1, 1],
  meadow: [1.04, 1, 0.92],
  pines: [0.86, 0.7, 0.86],
  night: [0.36, 0.5, 0.52],
};

const journey = find("[data-journey]");
const stage = find("[data-stage]");
const sky = find("[data-sky]");
const walker = find("[data-walker]");
const hello = find("[data-desk]");
const words = findAll("[data-words]");
const whole = find("[data-whole]");
const masthead = find("[data-masthead]");
const billy = billyIn(find("[data-billy]", walker));
const clockFace = find("[data-clock]");
const chat = find("[data-chat]");
const thread = find("[data-thread]");
const groundAtRest = find(".ground-at-rest");
const inked = [masthead, clockFace, chat, ...words];
const helloShown = [hello, groundAtRest];
const wholeShown = [sky, whole];
const dayShown = [chat, clockFace];
const talk = createTalk(chat);

const mix = (from: number, to: number, share: number) =>
  from + (to - from) * share;
const ease = (from: number, to: number, value: number) => {
  const share = unit((value - from) / (to - from));
  return share * share * (3 - 2 * share);
};
const minutesOf = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
};
const clockOf = (total: number) =>
  `${Math.floor(total / 60)}:${String(Math.floor(total % 60)).padStart(2, "0")}`;

const track = [
  { turn: homeTurn, sky: "river", minute: minutesOf("6:20") },
  ...stops.map(({ turn, sky: above, clock }) => ({
    turn,
    sky: above,
    minute: minutesOf(clock),
  })),
  {
    turn: homeAgain,
    sky: version.latestSky,
    minute: minutesOf(version.lastClock) + minutesToTheFinale,
  },
] satisfies readonly {
  turn: number;
  sky: Stop["sky"];
  minute: number;
}[];

interface Course {
  step: number;
  index: number;
  arrived: number;
  share: number;
  walk: number;
}

const scrolledStep = () => {
  const { top } = journey.getBoundingClientRect();
  const raw = -top / (stage.clientHeight * stepInViewports);
  return Math.max(0, Math.min(finale, raw));
};

const courseAt = (step: number): Course => {
  const index = Math.min(Math.floor(step), finale - 1);
  const share = ease(0.14, 0.86, step - index);
  const walk = mix(share, step - index, strollShare);
  return { step, index, share, walk, arrived: index + share };
};

const between = <T>(
  { index }: Course,
  read: (one: (typeof track)[number]) => T
): readonly [T, T] => {
  const from = track[index] ?? track[0];
  const to = track[index + 1] ?? from;
  return [read(from), read(to)];
};

const layoutOf = (arrived: number) => {
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const isLow = height <= 500 && width > height;
  const isNarrow = width <= 860 && !isLow;
  const rise = ease(0.05, 1, arrived);
  const away = ease(last, finale, arrived);
  const nearRadius = Math.min(
    1300,
    Math.max(width * 0.72, height * (isNarrow ? 0.62 : 0.95))
  );
  const farRadius = Math.min(width * (isNarrow ? 0.4 : 0.3), height * 0.3);
  const narrowStart = height <= 740 ? 0.66 : 0.59;
  const horizon = mix(
    height * (isNarrow ? narrowStart : 0.81),
    height * (isNarrow ? 0.86 : 0.83),
    rise
  );
  const radius = mix(nearRadius, farRadius, away);
  const centerY = mix(horizon + nearRadius, height * 0.56, away);
  const walkerSize = mix(
    isNarrow ? 104 : Math.min(168, height * 0.17),
    isNarrow ? 66 : Math.min(124, height * 0.135),
    rise
  );
  const aside = Math.min(320, width * (isNarrow ? 0.3 : 0.22));
  const walkAngle = -Math.asin(aside / nearRadius) * rise * (1 - away);
  return {
    walkAngle,
    width,
    height,
    horizon,
    radius,
    centerY,
    walkerSize,
  };
};

type Layout = ReturnType<typeof layoutOf>;

const skyOf = (course: Course) => {
  const [from, to] = between(course, ({ sky: above }) => skies.indexOf(above));
  return mix(from, to, course.share);
};

const measured = {
  journeyBottom: 0,
  skyTop: 0,
  skyHeight: 0,
  barBottom: 0,
  wholeHeight: 0,
  inkedTops: [] as number[],
};

const measure = () => {
  measured.journeyBottom = journey.getBoundingClientRect().bottom;
  const skyRect = sky.getBoundingClientRect();
  measured.skyTop = skyRect.top;
  measured.skyHeight = skyRect.height;
  measured.barBottom = masthead.getBoundingClientRect().bottom;
  measured.wholeHeight = whole.offsetHeight;
  measured.inkedTops = inked.map((element) => {
    const { top, height } = element.getBoundingClientRect();
    return top + Math.min(height, inkReach) / 2;
  });
};

const underTheBar = ({ height, centerY }: Layout) => {
  const stageTop = Math.min(0, measured.journeyBottom - height);
  const wholeTop = stageTop + centerY - measured.wholeHeight / 2;
  return Math.max(-softEdge, measured.barBottom - wholeTop);
};

const waveAt = (course: Course) => {
  const nightShare = unit(skyOf(course) - skies.indexOf("pines"));
  const { skyTop: top, skyHeight: height } = measured;
  if (sky.classList.contains("is-living")) {
    return top + height * mix(waveStart, waveEnd, nightShare);
  }
  return nightShare < 0.5 ? Number.POSITIVE_INFINITY : top;
};

const darkenBelow = (wave: number) => {
  for (const [index, element] of inked.entries()) {
    element.classList.toggle(
      "is-night",
      (measured.inkedTops[index] ?? 0) > wave
    );
  }
};

const tintOf = (course: Course): Color => {
  const [from, to] = between(course, ({ sky: above }) => tints[above]);
  return [0, 1, 2].map((channel) =>
    mix(from[channel] ?? 1, to[channel] ?? 1, course.share)
  ) as unknown as Color;
};

let shown = 0;
let walked = 0;

const show = async (next: number) => {
  if (next === shown) {
    return;
  }
  shown = next;
  const stop = stops[next - 1];
  billy?.work(false);
  if (!stop) {
    return;
  }
  billy?.holdStar(false);
  billy?.work(true);
  await talk(stop);
  if (shown === next) {
    billy?.work(false);
    billy?.play("hop");
  }
};

const present = (element: HTMLElement, strength: number) => {
  element.inert = strength < 0.02;
};

const written = new WeakMap<HTMLElement, Map<string, string>>();

const writeIfChanged = (element: HTMLElement, name: string, value: string) => {
  const values = written.get(element) ?? new Map<string, string>();
  written.set(element, values);
  if (values.get(name) === value) {
    return;
  }
  values.set(name, value);
  element.style.setProperty(name, value);
};

const writeAll = (
  elements: readonly HTMLElement[],
  name: string,
  value: string
) => {
  for (const element of elements) {
    writeIfChanged(element, name, value);
  }
};

const place = (course: Course) => {
  const { step, arrived, share } = course;
  const layout = layoutOf(arrived);
  const [fromMinute, toMinute] = between(course, ({ minute }) => minute);
  const helloStrength = 1 - ease(0.1, 0.34, step);
  const wholeStrength = ease(finale - 0.3, finale - 0.04, step);
  writeIfChanged(stage, "--horizon", `${layout.horizon}px`);
  writeIfChanged(stage, "--walker", `${layout.walkerSize}px`);
  writeIfChanged(stage, "--world-y", `${layout.centerY}px`);
  writeIfChanged(whole, "--under-bar", `${underTheBar(layout)}px`);
  writeAll(helloShown, "--hello", String(helloStrength));
  writeAll(wholeShown, "--whole", String(wholeStrength));
  writeAll(
    dayShown,
    "--day",
    String(ease(0.5, 0.72, step) * (1 - ease(last + 0.25, last + 0.5, step)))
  );
  present(hello, helloStrength);
  present(whole, wholeStrength);
  let talking = 0;
  for (const [index, word] of words.entries()) {
    const stop = index + 1;
    const strength =
      ease(stop - 0.46, stop - 0.28, step) *
      (1 - ease(stop + 0.32, stop + 0.48, step));
    talking = Math.max(talking, strength);
    writeIfChanged(word, "opacity", String(strength));
    writeIfChanged(
      word,
      "translate",
      `0 ${(1 - strength) * (step < stop ? 22 : -22)}px`
    );
    present(word, strength);
  }
  writeIfChanged(thread, "--talking", String(talking));
  find("[data-time]").textContent = clockOf(mix(fromMinute, toMinute, share));
  darkenBelow(waveAt(course));
  sky.dataset.place = skies[Math.round(skyOf(course))];
  const float =
    Math.sin(walked * floatTurns) ** 2 * floatHeight * 4 * share * (1 - share);
  const x = Math.sin(layout.walkAngle) * layout.radius;
  const y = layout.centerY - Math.cos(layout.walkAngle) * layout.radius;
  walker.style.transform = `translate(${x}px, ${y - layout.walkerSize * 0.92 - float}px) rotate(${layout.walkAngle}rad)`;
  return layout;
};

const turnOf = (course: Course) => {
  const [from, to] = between(course, ({ turn }) => turn);
  return mix(from, to, course.walk);
};

let course = courseAt(scrolledStep());

const follow = ({ delta }: { delta: number }) => {
  const goal = scrolledStep();
  const gap = goal - course.step;
  const isSettled = Math.abs(gap) < 0.0004;
  course = courseAt(
    isReduced() || isSettled
      ? goal
      : course.step + gap * (1 - Math.exp((-delta / 1000) * followRate))
  );
};

const edges: { tint?: Awaited<ReturnType<typeof createEdges>> } = {};

const startEdges = async () => {
  edges.tint = await createEdges(skies);
};

const startWorld = async () => {
  const ground: { draw?: Awaited<ReturnType<typeof createGround>> } = {};
  let drift = 0;
  let drawnKey = "";
  const draw = ({ delta }: { delta: number }) => {
    const bottom = measured.journeyBottom;
    if (bottom < -80) {
      return;
    }
    const away = ease(last, finale, course.arrived);
    const key = [
      course.step,
      window.innerWidth,
      window.innerHeight,
      Boolean(ground.draw),
      Boolean(edges.tint),
      sky.classList.contains("is-living"),
      bottom,
    ].join(" ");
    const isStill = key === drawnKey && away === 0;
    drawnKey = key;
    if (isStill) {
      return;
    }
    const layout = place(course);
    drift += isReduced() ? 0 : (delta / 1000) * 0.006 * away;
    const turn = turnOf(course);
    walked = turn;
    ground.draw?.({
      center: [layout.width / 2, layout.centerY],
      radius: layout.radius,
      turn: turn + drift,
      tint: tintOf(course),
      glow: ease(last - 2.4, last - 0.4, course.arrived),
      lift: 1 + away * 0.4,
    });
    const visibleHeight = window.innerHeight;
    edges.tint?.({
      sky: skyOf(course),
      turn: turn + drift,
      tint: tintOf(course),
      depth: ease(
        0,
        1,
        1 - Math.abs(visibleHeight - layout.centerY) / layout.radius
      ),
      away: ease(0.15, 0.5, away),
      top: bottom > 0,
      bottom: bottom >= visibleHeight,
    });
    if (ground.draw) {
      stage.classList.add("is-turning");
    }
    show(Math.min(last, Math.round(course.arrived)));
  };
  measure();
  place(course);
  frame.read(measure, true);
  frame.update(follow, true);
  frame.render(draw, true);
  ground.draw = await createGround(find<HTMLCanvasElement>("[data-ground]"));
};

const startSky = async () => {
  const landscape = await bringToLife(sky, {
    paintings: skies.map((name) => paintings[name]),
  });
  if (!landscape) {
    return;
  }
  sky.classList.add("is-living");
  frame.update(() => landscape.position.set(skyOf(course)), true);
};

startGlide();
startDesk();
startWorld();
if (version.hasScenery) {
  startEdges();
  startSky();
}
