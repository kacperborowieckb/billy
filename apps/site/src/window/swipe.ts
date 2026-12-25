import { isStill, shiftOf, springBack } from "./motion";

const enough = 44;
const shortestFlick = 16;
const flickSpeed = 0.11;
const intent = 8;
const steepness = 1.5;

export const onSwipe = (
  surface: HTMLElement,
  moved: HTMLElement,
  turn: (direction: 1 | -1) => void
) => {
  let startX = 0;
  let startY = 0;
  let startedAt = 0;
  let caughtAt = 0;
  let isTracking = false;
  let isDragging = false;
  let returning: Animation | undefined;

  const follow = (shift: number) => {
    moved.style.translate = `${shift}px`;
  };

  const catchReturning = () => {
    caughtAt = 0;
    if (returning?.playState === "running") {
      caughtAt = shiftOf(getComputedStyle(moved).translate);
      returning.cancel();
      follow(caughtAt);
      isDragging = true;
    }
  };

  const release = () => {
    isTracking = false;
    isDragging = false;
    moved.style.removeProperty("translate");
  };

  const giveUp = () => {
    if (isDragging && !isStill) {
      returning = springBack(moved);
    }
    release();
  };

  surface.addEventListener(
    "touchstart",
    ({ touches, timeStamp }) => {
      if (touches.length > 1) {
        giveUp();
        return;
      }
      isTracking = true;
      startedAt = timeStamp;
      startX = touches[0].clientX;
      startY = touches[0].clientY;
      catchReturning();
    },
    { passive: true }
  );

  surface.addEventListener(
    "touchmove",
    ({ touches }) => {
      if (!isTracking) {
        return;
      }
      const across = touches[0].clientX - startX;
      const down = touches[0].clientY - startY;
      if (
        !isDragging &&
        Math.abs(across) > intent &&
        Math.abs(across) > Math.abs(down) * steepness
      ) {
        isDragging = true;
        startX += Math.sign(across) * intent;
      }
      if (isDragging && !isStill) {
        follow(caughtAt + touches[0].clientX - startX);
      }
    },
    { passive: true }
  );

  surface.addEventListener("touchend", ({ changedTouches, timeStamp }) => {
    if (!isDragging) {
      release();
      return;
    }
    const across = changedTouches[0].clientX - startX;
    const isFlick =
      Math.abs(across) > shortestFlick &&
      Math.abs(across) / (timeStamp - startedAt) > flickSpeed;
    if (isFlick || Math.abs(across + caughtAt) > enough) {
      turn(across + caughtAt < 0 ? 1 : -1);
      release();
      return;
    }
    giveUp();
  });

  surface.addEventListener("touchcancel", giveUp);
};
