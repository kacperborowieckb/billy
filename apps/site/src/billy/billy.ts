import { cancelFrame, frame, springValue } from "motion";
import type { MotionValue } from "motion";

import { springs } from "../scripts/springs";
import { isReduced, whenActive } from "../scripts/watch";
import { acts, airActs, idleActs, rest, starActs } from "./acts";
import type { Act, Channel, Pose } from "./acts";
import { eyeShape, floatingShape } from "./shapes";
import { anotherWork, moveOf } from "./works";
import type { Move, Work } from "./works";

const noticeDistance = 340;
const gazeLimit = 5;
const attentionSeconds = 2.4;
const blinkSeconds = 0.18;
const raysSeconds = 0.6;
const glintSeconds = 0.9;
const glintEvery = 2.8;
const channels = Object.keys(rest) as Channel[];
const starPose: Pose = { star: 1, rightRaise: 1 };
const sleepPose: Pose = { asleep: 1, lean: 8, lift: 5, stretch: -0.04 };

interface Point {
  x: number;
  y: number;
}

export interface Billy {
  play: (act: keyof typeof acts) => void;
  work: (isWorking: boolean) => void;
  holdStar: (held: boolean) => void;
  watch: (point?: Point) => void;
  glide: (pose: Pose) => void;
}

const unit = (value: number) => Math.max(0, Math.min(1, value));
const pulse = (elapsed: number, length: number) =>
  elapsed < 0 || elapsed > length ? 0 : Math.sin((elapsed / length) * Math.PI);
const between = (least: number, most: number) =>
  least + Math.random() * (most - least);

const partsOf = (host: HTMLElement) => {
  const part = (name: string) => host.querySelector<SVGElement>(`.w-${name}`);
  const body = part("billy");
  const eyes = part("eyes");
  const leftFin = part("left-fin");
  const rightFin = part("right-fin");
  const star = part("light");
  const rays = part("rays");
  const glow = part("glow");
  const glint = part("glint");
  const twinkles = [...host.querySelectorAll<SVGElement>(".w-twinkle")];
  if (
    !(body && eyes && leftFin && rightFin) ||
    !(star && rays && glow && glint)
  ) {
    return;
  }
  const cloth = [...host.querySelectorAll<SVGElement>(".w-body, .w-wake")].map(
    (path) => ({ path, shape: path.getAttribute("d") ?? "" })
  );
  const eyeballs = [...eyes.querySelectorAll("path")].map((path) => ({
    path,
    place: path.getAttribute("transform") ?? "",
  }));
  return {
    light: lightBefore(leftFin),
    body,
    cloth,
    eyes,
    eyeballs,
    leftFin,
    rightFin,
    star,
    rays,
    glow,
    glint,
    twinkles,
  };
};

type Parts = NonNullable<ReturnType<typeof partsOf>>;

const shineStar = ({ glow, glint, twinkles }: Parts, seconds: number) => {
  glow.setAttribute("opacity", String(0.75 + Math.sin(seconds * 2.4) * 0.25));
  const sweep = Math.min(1, (seconds % glintEvery) / glintSeconds);
  glint.setAttribute("transform", `translate(${-30 + sweep * 60} 0)`);
  for (const [index, twinkle] of twinkles.entries()) {
    const spark = Math.max(0, Math.sin(seconds * 2.2 + index * 2.1));
    const center = twinkle.dataset.center ?? "";
    twinkle.setAttribute("opacity", String(spark));
    twinkle.setAttribute(
      "transform",
      `translate(${center}) scale(${0.4 + spark * 0.6})`
    );
  }
};

const lightBefore = (leftFin: SVGElement) => {
  const light = document.createElementNS("http://www.w3.org/2000/svg", "g");
  leftFin.before(light);
  return light;
};

const draw = (
  parts: Parts,
  pose: Record<Channel, number>,
  moments: { seconds: number; blink: number; rays: number; move: Move }
) => {
  const { seconds, move } = moments;
  const breath = Math.sin(seconds * (pose.asleep > 0.5 ? 1.5 : 2.1));
  const height = 1 + pose.stretch + breath * 0.012;
  const width = 1 - pose.stretch * 0.6 - breath * 0.008;
  parts.body.setAttribute(
    "transform",
    `translate(66 0) scale(${pose.turn} 1) translate(-66 0) translate(0 ${pose.lift + move.lift - breath * 1.2}) rotate(${pose.lean + move.lean} 70 112) translate(66 112) scale(${width} ${height}) translate(-66 -112)`
  );
  if (pose.drift > 0) {
    for (const { path, shape } of parts.cloth) {
      path.setAttribute("d", floatingShape(shape, seconds, pose.drift));
    }
  }
  const happiness = unit(pose.happy + move.happy);
  const sleepiness = unit(pose.asleep);
  const lid = 1 - moments.blink * 0.92 * (1 - happiness) * (1 - sleepiness);
  const busy = unit(pose.busy);
  const focus = unit(pose.focus);
  const eye = eyeShape(happiness, sleepiness, focus);
  for (const [index, { path, place }] of parts.eyeballs.entries()) {
    const brow = (index === 0 ? 6 : -6) * focus;
    path.setAttribute("transform", `${place} rotate(${brow}) scale(1 ${lid})`);
    path.setAttribute("d", eye);
  }
  parts.eyes.setAttribute(
    "transform",
    `translate(${pose.lookX + move.lookX} ${pose.lookY + move.lookY})`
  );
  parts.leftFin.setAttribute(
    "transform",
    `translate(${pose.leftRaise * -29 + move.leftX} ${pose.leftRaise * -26 + breath * 0.8 + move.leftY}) rotate(${pose.leftRaise * 40 + pose.leftWave} 62 92)`
  );
  const rightHand = `translate(${move.rightX} ${pose.rightRaise * -8 - breath * 0.8 + move.rightY})`;
  parts.light.setAttribute("opacity", String(busy));
  parts.rightFin.setAttribute(
    "transform",
    `${rightHand} rotate(${pose.rightRaise * -36} 112 91) translate(112 0) scale(${1 - pose.rightFront * 1.8} 1) translate(-112 0)`
  );
  shineStar(parts, seconds);
  const shine = 1 + Math.sin(seconds * 2.4) * 0.05;
  const star = unit(pose.star);
  const front = unit(pose.starFront);
  const starX = 133 - front * 49;
  const starY = 37 - pose.starLift + front * 47;
  parts.star.setAttribute("opacity", String(Math.min(1, star * 2)));
  parts.star.setAttribute(
    "transform",
    `translate(${starX} ${starY}) rotate(${Math.sin(seconds * 1.3) * 9 + (1 - star) * -90 + pose.starLift * 5}) scale(${pose.star * 1.3 * shine * move.star}) translate(-134 -55)`
  );
  parts.rays.setAttribute("opacity", String(moments.rays));
  parts.rays.setAttribute(
    "transform",
    `translate(132 34) scale(${0.7 + moments.rays * 0.5}) translate(-134 -22)`
  );
};

const createBilly = (host: HTMLElement): Billy | undefined => {
  const parts = partsOf(host);
  if (!parts) {
    return;
  }
  host.classList.add("is-rigged");
  const sleeps = host.dataset.billy === "asleep";
  const pose = Object.fromEntries(
    channels.map((channel) => [
      channel,
      springValue<number>(
        (sleeps && sleepPose[channel]) || rest[channel],
        springs.body
      ),
    ])
  ) as Record<Channel, MotionValue<number>>;

  let seconds = between(0, 9);
  let hasStar = false;
  let pointer: Point | undefined;
  let pointerSeen = Number.NEGATIVE_INFINITY;
  let subject: Point | undefined;
  let carried: Pose = {};
  let wasNear = false;
  let act: Act | undefined;
  let work: Work | undefined;
  let workBegan = 0;
  let lastWork: Work | undefined;
  let actBegan = 0;
  let nextAct = seconds + between(3, 6);
  let turn = Math.floor(between(0, idleActs.length));
  let blinkBegan = seconds + between(1, 4);
  let raysBegan = Number.NEGATIVE_INFINITY;

  const moodOf = (): Pose => {
    const base = hasStar ? starPose : {};
    return { ...(sleeps && !hasStar ? sleepPose : base), ...carried };
  };

  const begin = (next: Act) => {
    act = next;
    actBegan = seconds;
  };

  const actPose = (): Pose => {
    if (!act) {
      return {};
    }
    const elapsed = seconds - actBegan;
    const reached = act.findLast(([at]) => at <= elapsed);
    if (reached === act.at(-1)) {
      act = undefined;
      nextAct = seconds + between(3.5, 7);
    }
    return reached?.[1] ?? {};
  };

  const gazeAt = (point: Point, box: DOMRect): { pose: Pose; near: number } => {
    const awayX = point.x - box.left - box.width / 2;
    const awayY = point.y - box.top - box.height / 2;
    const distance = Math.hypot(awayX, awayY) || 1;
    const reach = Math.min(1, distance / (box.width * 0.9)) * gazeLimit;
    const lookX = (awayX / distance) * reach * Math.sign(carried.turn ?? 1);
    return {
      near: unit(1 - (distance - box.width * 0.5) / noticeDistance),
      pose: {
        lookX,
        lookY: (awayY / distance) * reach * 0.8,
        lean: lookX * 1.1,
      },
    };
  };

  const isInside = (point: Point, box: DOMRect) =>
    point.x > box.left &&
    point.x < box.right &&
    point.y > box.top &&
    point.y < box.bottom;

  const attention = (): Pose => {
    const box = host.getBoundingClientRect();
    if (subject) {
      return gazeAt(subject, box).pose;
    }
    if (!pointer) {
      return {};
    }
    const isOver = isInside(pointer, box);
    if (isOver && !wasNear) {
      begin(acts.wave);
    }
    wasNear = isOver;
    if (isOver) {
      return { asleep: 0, happy: 1 };
    }
    const gaze = gazeAt(pointer, box);
    if (gaze.near === 0 || seconds - pointerSeen > attentionSeconds) {
      return {};
    }
    nextAct = Math.max(nextAct, seconds + 2);
    return {
      ...gaze.pose,
      asleep: 0,
      happy: gaze.near > 0.82 ? 1 : 0,
    };
  };

  const decide = () => {
    if (!(act || sleeps || work) && seconds > nextAct) {
      const grounded = hasStar ? starActs : idleActs;
      const repertoire = carried.drift ? airActs : grounded;
      turn += 1;
      begin(repertoire[turn % repertoire.length] ?? acts.hop);
    }
    if (seconds > blinkBegan + blinkSeconds) {
      blinkBegan = seconds + (Math.random() < 0.2 ? 0.12 : between(2.2, 5.5));
    }
    const target = {
      ...rest,
      ...moodOf(),
      ...(work ? { asleep: 0, happy: 0, ...work.pose, busy: 1 } : attention()),
      ...actPose(),
    };
    for (const channel of channels) {
      pose[channel].set(target[channel]);
    }
  };

  const paint = () => {
    const now = Object.fromEntries(
      channels.map((channel) => [channel, pose[channel].get()])
    ) as Record<Channel, number>;
    const worked = seconds - workBegan;
    lastWork?.paint?.(parts.light, worked);
    draw(parts, now, {
      seconds,
      move: moveOf(lastWork, worked, unit(now.busy)),
      blink: pulse(seconds - blinkBegan, blinkSeconds),
      rays: pulse(seconds - raysBegan, raysSeconds),
    });
  };

  const live = ({ delta }: { delta: number }) => {
    seconds += delta / 1000;
    decide();
    paint();
  };

  const holdStill = () => {
    const still = { ...rest, ...moodOf() };
    for (const channel of channels) {
      pose[channel].jump(still[channel]);
    }
    paint();
  };

  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType !== "touch") {
        pointer = { x: event.clientX, y: event.clientY };
        pointerSeen = seconds;
      }
    },
    { passive: true }
  );
  host.addEventListener("pointerdown", () => begin(acts.wave));
  whenActive(host, (active) => {
    cancelFrame(live);
    if (active) {
      frame.render(live, true);
    } else if (isReduced()) {
      holdStill();
    }
  });
  paint();

  return {
    play: (name) => begin(acts[name]),
    work(isWorking) {
      work = isWorking ? anotherWork(lastWork) : undefined;
      act = undefined;
      if (work) {
        lastWork = work;
        workBegan = seconds;
        parts.light.innerHTML = work.light ?? "";
      }
      nextAct = seconds + between(3.5, 7);
    },
    holdStar(held) {
      if (held === hasStar) {
        return;
      }
      hasStar = held;
      if (isReduced()) {
        holdStill();
        return;
      }
      if (held) {
        raysBegan = seconds + 0.12;
        begin(acts.hop);
      }
    },
    watch(point) {
      subject = point;
    },
    glide(next) {
      carried = next;
      if (isReduced()) {
        holdStill();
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
