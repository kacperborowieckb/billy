import { cancelFrame, frame } from "motion";

import { isReduced, whenActive } from "../scripts/watch";
import { lengthOf } from "./acts";
import type { Mood } from "./acts";
import { paperSurface, vectorSurface } from "./canvases";
import { clamp } from "./curves";
import { lookNamed } from "./looks";
import { Rig } from "./rig";

const noticeDistance = 340;
const attentionSeconds = 2.4;
const works = ["gnaw", "think"] as const satisfies readonly Mood[];

interface Place {
  x: number;
  y: number;
}

type Aim = readonly [x: number, y: number];

const acts = { hop: "hop", wave: "hello" } as const satisfies Record<
  string,
  Mood
>;

export interface Billy {
  play: (act: keyof typeof acts) => void;
  work: (isWorking: boolean) => void;
  holdStar: (held: boolean) => void;
  watch: (place?: Place) => void;
  walk: (widths: number) => void;
}

const aimAt = (place: Place, box: DOMRect): Aim => {
  const awayX = place.x - box.left - box.width * 0.55;
  const awayY = place.y - box.top - box.height * 0.35;
  return [
    clamp(awayX / (box.width * 0.9), -1, 1),
    clamp(awayY / (box.height * 0.9), -1, 1),
  ];
};

const distanceTo = (place: Place, box: DOMRect) => {
  const awayX = Math.max(box.left - place.x, 0, place.x - box.right);
  const awayY = Math.max(box.top - place.y, 0, place.y - box.bottom);
  return Math.hypot(awayX, awayY);
};

const surfaceOf = (host: HTMLElement) => {
  const svg = host.querySelector<SVGSVGElement>("svg.billy-figure");
  const look = lookNamed(host.dataset.look);
  const createSurface =
    host.dataset.drawing === "paper" ? paperSurface : vectorSurface;
  const paint = svg && createSurface(svg, look);
  return paint ? { paint, look } : undefined;
};

const createBilly = (host: HTMLElement): Billy | undefined => {
  const surface = surfaceOf(host);
  if (!surface) {
    return;
  }
  const { paint, look } = surface;
  const sleeps = host.dataset.billy === "asleep";
  let hasStar = false;
  let work: (typeof works)[number] | undefined;
  let worksDone = 0;
  let act: { mood: Mood; left: number } | undefined;
  let subject: Place | undefined;
  let pointer: Place | undefined;
  let pointerSeen = 0;
  let isNear = false;
  let isOver = false;

  const lastingMood = (): Mood => {
    if (work) {
      return work;
    }
    if (hasStar) {
      return "proud";
    }
    return sleeps && !isNear ? "sleep" : "idle";
  };

  const rig = new Rig(look, lastingMood(), Math.random() * 9);

  const begin = (mood: Mood) => {
    act = { mood, left: lengthOf[mood] ?? 0 };
    rig.restart(mood);
  };

  const notice = (seconds: number): Aim | undefined => {
    const box = host.getBoundingClientRect();
    if (subject) {
      return aimAt(subject, box);
    }
    pointerSeen += seconds;
    const distance = pointer ? distanceTo(pointer, box) : noticeDistance;
    const wasOver = isOver;
    isOver = distance === 0;
    isNear =
      isOver || (distance < noticeDistance && pointerSeen < attentionSeconds);
    if (isOver && !(wasOver || work || hasStar)) {
      begin("hello");
    }
    return isNear && pointer ? aimAt(pointer, box) : undefined;
  };

  const live = ({ delta }: { delta: number }) => {
    const seconds = delta / 1000;
    const aim = notice(seconds);
    if (act) {
      act.left -= seconds * look.movement.speed;
      if (act.left <= 0) {
        act = undefined;
      }
    }
    rig.set(act?.mood ?? lastingMood());
    rig.advance(seconds, aim);
    paint(rig.figure);
  };

  const holdStill = () => {
    rig.hold(lastingMood());
    paint(rig.figure);
  };

  const settleIfReduced = () => {
    if (isReduced()) {
      holdStill();
    }
  };

  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType !== "touch") {
        pointer = { x: event.clientX, y: event.clientY };
        pointerSeen = 0;
      }
    },
    { passive: true }
  );
  host.addEventListener("pointerdown", () => begin("hello"));
  whenActive(host, (active) => {
    cancelFrame(live);
    if (active) {
      frame.render(live, true);
    } else {
      settleIfReduced();
    }
  });
  paint(rig.figure);

  return {
    play: (name) => begin(acts[name]),
    work(isWorking) {
      act = undefined;
      work = isWorking ? works[worksDone % works.length] : undefined;
      worksDone += Number(isWorking);
      settleIfReduced();
    },
    holdStar(held) {
      hasStar = held;
      settleIfReduced();
    },
    watch(place) {
      subject = place;
    },
    walk(widths) {
      if (!isReduced()) {
        rig.walk(widths);
      }
    },
  };
};

const billys = new WeakMap<HTMLElement, Billy>();

export const billyIn = (host: HTMLElement) => {
  const billy = billys.get(host) ?? createBilly(host);
  if (billy) {
    billys.set(host, billy);
  }
  return billy;
};

export const startBillys = () => {
  for (const host of document.querySelectorAll<HTMLElement>("[data-billy]")) {
    billyIn(host);
  }
};
