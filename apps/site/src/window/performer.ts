import { lengthOf } from "../billy/acts";
import type { Mood } from "../billy/acts";
import { clamp, lerp } from "../billy/curves";
import { penBilly } from "../billy/pen-billy";

const figureSize = 72;
const topSpeed = 90;
const roomAtTheCorners = 54;
const roomForTheHeadline = 246;
const besideHeadline = matchMedia("(max-width: 700px)");
const reach = 240;
const actSeconds = 4;
const pastimeAfter = 6;
const watchesPointerFor = 2.5;
const pastimes: readonly Mood[] = ["gnaw", "hello", "think"];

interface Point {
  x: number;
  y: number;
}

export interface Performer {
  goTo: (share: number) => void;
  act: (mood: Mood, seconds?: number) => void;
  hold: (mood: Mood) => void;
  advance: (seconds: number) => void;
}

const onPixel = (length: number) =>
  Math.round(length * devicePixelRatio) / devicePixelRatio;

export const performerOn = (
  frame: HTMLElement,
  canvas: HTMLCanvasElement,
  startsAt: number
): Performer => {
  const billy = penBilly(canvas, { size: figureSize, mood: "idle" });
  const { x: footX, y: footY } = billy.foot;
  const placeOf = (share: number) =>
    besideHeadline.matches
      ? lerp(roomForTheHeadline, frame.offsetWidth - 42, share)
      : lerp(roomAtTheCorners, frame.offsetWidth - roomAtTheCorners, share);

  let share = startsAt;
  let x = placeOf(share);
  let speed = 0;
  let isWalking = false;
  let facing = -1;
  let turned = -1;
  let mood: Mood = "idle";
  let actEndsIn = 0;
  let idleFor = 0;
  let pastime = 0;
  let pointer: Point | undefined;
  let pointerRestedFor = 0;

  const paint = () => {
    const width = Math.abs(turned) < 0.08 ? 0.08 : turned;
    const isTurning = Math.abs(turned - facing) > 0.01;
    const center = onPixel(billy.side / 2);
    const flip = isTurning ? width : facing;
    const exactLeft = x - center - (footX - center) * flip;
    const left = isWalking || isTurning ? exactLeft : onPixel(exactLeft);
    canvas.style.transformOrigin = `${center}px 0`;
    canvas.style.transform = `translate(${left}px, ${onPixel(-footY)}px) scaleX(${flip})`;
    billy.paint();
  };

  const act = (next: Mood, seconds = lengthOf[next] ?? actSeconds) => {
    mood = next;
    actEndsIn = seconds;
    idleFor = 0;
    if (!isWalking) {
      billy.rig.restart(next);
    }
  };

  const faceTheMiddle = () => {
    facing = x > frame.offsetWidth / 2 ? -1 : 1;
  };

  const walk = (seconds: number) => {
    const away = placeOf(share) - x;
    if (Math.abs(away) < 0.01) {
      isWalking = false;
      speed = 0;
      faceTheMiddle();
      billy.rig.restart(mood);
      return;
    }
    facing = Math.sign(away);
    speed = lerp(
      speed,
      Math.min(topSpeed, 18 + Math.abs(away) * 2.6),
      1 - Math.exp(-seconds * 6)
    );
    const step = Math.min(Math.abs(away), speed * seconds);
    x += facing * step;
    billy.rig.walk(step / figureSize);
  };

  const stay = (seconds: number) => {
    x = placeOf(share);
    if (mood !== "idle") {
      actEndsIn -= seconds;
      if (actEndsIn <= 0) {
        mood = "idle";
      }
      return;
    }
    idleFor += seconds;
    if (idleFor > pastimeAfter) {
      act(pastimes[pastime % pastimes.length]);
      pastime += 1;
    }
  };

  const gaze = (): readonly [number, number] => {
    if (!pointer || pointerRestedFor > watchesPointerFor) {
      return [0.35, 0.85];
    }
    const { left, top } = frame.getBoundingClientRect();
    return [
      clamp((facing * (pointer.x - left - x)) / reach, -1, 1),
      clamp((pointer.y - top + figureSize * 0.6) / reach, -1, 1),
    ];
  };

  addEventListener("pointermove", ({ clientX, clientY, pointerType }) => {
    if (pointerType !== "touch") {
      pointer = { x: clientX, y: clientY };
      pointerRestedFor = 0;
    }
  });

  return {
    goTo: (next) => {
      share = next;
      isWalking = true;
    },
    act,
    hold: (next) => {
      billy.rig.hold(next);
      paint();
    },
    advance: (seconds) => {
      pointerRestedFor += seconds;
      (isWalking ? walk : stay)(seconds);
      turned = lerp(turned, facing, 1 - Math.exp(-seconds * 14));
      billy.rig.set(isWalking ? "idle" : mood);
      billy.rig.advance(seconds, gaze());
      paint();
    },
  };
};
