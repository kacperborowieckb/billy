import { cancelFrame, frame } from "motion";

import { startBillys } from "../billy/billy";
import type { Landscape } from "../landscape/landscape";
import { paintings } from "../landscape/paintings";
import { startMasthead } from "../scripts/masthead";
import { startNight } from "../scripts/night";
import { bringToLife } from "../scripts/scenery";
import { isReduced, whenActive } from "../scripts/watch";
import { find, findAll, onScroll, unit } from "../world/scenes";
import { createTalker } from "./talker";
import { talks } from "./talks";
import { waterLine } from "./water-line";

const columns = 48;
const calmShare = 0.46;
const follow = 9;

const river = find("[data-river]");
const stage = find("[data-stage]");
const layers = findAll("[data-layer]");
const crest = find("[data-crest]");
const talkers = layers.map((layer) => createTalker(find(".phone", layer)));
const lastLayer = layers.length - 1;

let goal = 0;
let shown = 0;
let seconds = 0;
let playing = -1;
let landscape: Landscape | undefined;

const ease = (value: number) => value * value * (3 - 2 * value);

const readScroll = () => {
  const step = window.innerHeight * 1.35;
  const way = -river.getBoundingClientRect().top / step;
  const index = Math.max(0, Math.min(lastLayer, Math.floor(way)));
  const rise = ease(unit((way - index - calmShare) / (1 - calmShare)));
  goal = Math.min(lastLayer, index + rise);
  if (isReduced()) {
    goal = Math.round(goal);
  }
};

const talkOf = (next: number) => {
  if (next === playing) {
    return;
  }
  const before = talks[playing];
  if (before) {
    talkers[playing]?.finish(before);
  }
  playing = next;
  const talk = talks[next];
  if (talk) {
    talkers[next]?.play(talk);
  }
};

const cut = (index: number, rise: number) => {
  const { clientWidth: width, clientHeight: height } = stage;
  const time = landscape?.seconds() ?? seconds;
  const line = Array.from({ length: columns + 1 }, (_, column) => {
    const across = column / columns;
    const y = waterLine({ across, rise, seconds: time }) * height;
    return `${(across * width).toFixed(1)}px ${y.toFixed(1)}px`;
  });
  for (const [order, layer] of layers.entries()) {
    const isAbove = order === index;
    const isBelow = order === index + 1 && rise > 0;
    layer.classList.toggle("is-on", isAbove || isBelow);
    layer.style.clipPath = "";
    if (rise > 0 && isAbove) {
      layer.style.clipPath = `polygon(0 0, ${line.join(",")}, 100% 0)`;
    } else if (isBelow) {
      layer.style.clipPath = `polygon(0 100%, ${line.join(",")}, 100% 100%)`;
    }
    layer.inert = order !== Math.round(shown);
  }
  crest.setAttribute(
    "d",
    rise > 0 && rise < 1
      ? `M${line.map((point) => point.replaceAll("px", "")).join("L")}`
      : ""
  );
};

const draw = (delta: number) => {
  seconds += delta / 1000;
  const share = isReduced() ? 1 : 1 - Math.exp((-follow * delta) / 1000);
  shown += (goal - shown) * share;
  if (Math.abs(goal - shown) < 0.0008) {
    shown = goal;
  }
  landscape?.position.set(shown);
  const index = Math.min(lastLayer, Math.floor(shown));
  cut(index, shown - index);
  talkOf(Math.round(shown));
};

const live = ({ delta }: { delta: number }) => draw(delta);

const start = async () => {
  startMasthead();
  startBillys();
  startNight();
  for (const [index, talk] of talks.entries()) {
    talkers[index]?.rest(talk);
  }
  onScroll(() => {
    readScroll();
    if (isReduced()) {
      draw(16);
    }
  });
  whenActive(stage, (active) => {
    cancelFrame(live);
    if (active) {
      frame.update(live, true);
    }
  });
  landscape = await bringToLife(stage, {
    paintings: talks.map(({ place }) => paintings[place]),
  });
  stage.classList.toggle("is-living", Boolean(landscape));
};

start();
