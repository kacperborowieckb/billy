const enough = 44;
const furthestShift = 12;

export const onSwipe = (
  surface: HTMLElement,
  moved: HTMLElement,
  turn: (direction: 1 | -1) => void
) => {
  let startX = 0;
  let startY = 0;
  let isTracking = false;

  const release = () => {
    isTracking = false;
    moved.style.removeProperty("translate");
  };

  surface.addEventListener(
    "touchstart",
    ({ touches }) => {
      isTracking = touches.length === 1;
      startX = touches[0].clientX;
      startY = touches[0].clientY;
    },
    { passive: true }
  );

  surface.addEventListener(
    "touchmove",
    ({ touches }) => {
      if (isTracking) {
        const away = touches[0].clientX - startX;
        moved.style.translate = `${furthestShift * Math.tanh(away / 80)}px`;
      }
    },
    { passive: true }
  );

  surface.addEventListener("touchend", ({ changedTouches }) => {
    const across = changedTouches[0].clientX - startX;
    const down = changedTouches[0].clientY - startY;
    const isSwipe =
      isTracking &&
      Math.abs(across) > enough &&
      Math.abs(across) > Math.abs(down) * 1.5;
    release();
    if (isSwipe) {
      turn(across < 0 ? 1 : -1);
    }
  });

  surface.addEventListener("touchcancel", release);
};
