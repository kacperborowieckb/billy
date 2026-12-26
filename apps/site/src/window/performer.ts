import { lengthOf } from "@repo/pen-billy/acts";
import type { Mood } from "@repo/pen-billy/acts";
import { clamp, lerp } from "@repo/pen-billy/curves";
import { popAir, popHeight } from "@repo/pen-billy/errands";

import { PenBilly } from "../billy/pen-billy";
import type { Box } from "../paper/scale";
import type { Sheet } from "../paper/sheet";

const wideSize = 112;
const phoneSize = 92;
const topSpeed = 130;
const roomAtTheCorners = 66;
const roomForTheHeadline = 256;
const besideHeadline = matchMedia("(max-width: 700px)");
const feetAboveEdge = 2;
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
  stand: (frame: Box) => void;
  comeOut: () => void;
  goTo: (share: number) => void;
  act: (mood: Mood, seconds?: number) => void;
  hold: (mood: Mood) => void;
  advance: (seconds: number) => void;
}

export const performerOn = (
  sheet: Sheet,
  touched: HTMLElement,
  startsAt: number
): Performer => {
  const billy = new PenBilly(sheet, "idle");
  let frame: Box = { left: 0, top: 0, width: 0, height: 0 };
  const placeOf = (share: number) =>
    besideHeadline.matches
      ? lerp(roomForTheHeadline, frame.width - 50, share)
      : lerp(roomAtTheCorners, frame.width - roomAtTheCorners, share);

  let share = startsAt;
  let x = 0;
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
  let outFor = 0;
  let isOut = false;

  const paint = () => {
    const isTurning = Math.abs(turned - facing) > 0.01;
    const narrow = Math.abs(turned) < 0.08 ? 0.08 : turned;
    billy.paint({
      x: frame.left + x,
      line: frame.top - feetAboveEdge,
      rise: popHeight(clamp(outFor / popAir)) * billy.scale,
      flip: isTurning ? narrow : facing,
    });
    touched.style.translate = `${x}px`;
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
    facing = x > frame.width / 2 ? -1 : 1;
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
    billy.rig.walk(step / billy.size);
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
    return [
      clamp((facing * (pointer.x - frame.left - x)) / reach, -1, 1),
      clamp((pointer.y - frame.top + billy.size * 0.5) / reach, -1, 1),
    ];
  };

  addEventListener("pointermove", ({ pageX, pageY, pointerType }) => {
    if (pointerType !== "touch") {
      pointer = { x: pageX, y: pageY };
      pointerRestedFor = 0;
    }
  });

  return {
    stand: (box) => {
      frame = box;
      x = placeOf(share);
      billy.fit(besideHeadline.matches ? phoneSize : wideSize);
      faceTheMiddle();
      if (isOut) {
        paint();
      }
    },
    comeOut: () => {
      if (!isOut) {
        isOut = true;
        act("pop", popAir * 2);
      }
    },
    goTo: (next) => {
      share = next;
      isWalking = true;
    },
    act,
    hold: (next) => {
      isOut = true;
      outFor = popAir;
      turned = facing;
      billy.rig.hold(next);
      paint();
    },
    advance: (seconds) => {
      if (!isOut) {
        return;
      }
      outFor += seconds;
      pointerRestedFor += seconds;
      (isWalking ? walk : stay)(seconds);
      turned = lerp(turned, facing, 1 - Math.exp(-seconds * 14));
      billy.rig.set(isWalking ? "idle" : mood);
      billy.rig.advance(seconds, gaze());
      paint();
    },
  };
};
