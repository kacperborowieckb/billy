const tokens = getComputedStyle(document.documentElement);
const curveOf = (name: string) => tokens.getPropertyValue(name).trim();

const millisecondsOf = (name: string) => {
  const time = tokens.getPropertyValue(name).trim();
  return time.endsWith("ms")
    ? Number(time.slice(0, -2))
    : Number(time.slice(0, -1)) * 1000;
};

const entering = curveOf("--easing-standard");

export const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const leavingMilliseconds = millisecondsOf("--duration-leave");
export const gliding = {
  duration: millisecondsOf("--duration-glide"),
  easing: curveOf("--easing-drawer"),
};

const standard = millisecondsOf("--duration-standard");
export const recoloring = { duration: standard, easing: entering };

const haze = "blur(4px)";

export const arrive = (element: HTMLElement) => {
  element.animate(
    [
      {
        opacity: 0,
        filter: haze,
        transform: "translateY(8px) scale(0.94)",
      },
      {},
    ],
    { duration: millisecondsOf("--duration-unfold"), easing: entering }
  );
};

export const sharpen = (element: HTMLElement, shift = 0) => {
  element.animate([{ opacity: 0, filter: haze, translate: `${shift}px` }, {}], {
    duration: standard,
    easing: entering,
  });
};

export const fadeIn = (element: HTMLElement) => {
  element.animate([{ opacity: 0 }, {}], {
    duration: millisecondsOf("--duration-fade"),
    easing: entering,
  });
};

export const shiftOf = (translate: string) =>
  Number(translate.split("px")[0]) || 0;

export const leave = (element: HTMLElement, shift = 0) => {
  const { opacity, filter, translate } = getComputedStyle(element);
  return element.animate(
    [
      { opacity, filter, translate },
      {
        opacity: 0,
        filter: haze,
        translate: `${shiftOf(translate) + shift}px`,
      },
    ],
    { duration: leavingMilliseconds, easing: entering, fill: "forwards" }
  );
};

export const leaveForGood = (element: HTMLElement, shift = 0) => {
  leave(element, shift).addEventListener("finish", () => element.remove());
};

export const swap = (element: HTMLElement, change: () => void, shift = 0) => {
  if (isStill) {
    change();
    fadeIn(element);
    return;
  }
  const { opacity, filter, translate } = getComputedStyle(element);
  const old = element.cloneNode(true) as HTMLElement;
  Object.assign(old.style, { opacity, filter, translate });
  old.ariaHidden = "true";
  old.removeAttribute("aria-live");
  element.before(old);
  leaveForGood(old, -shift);
  change();
  sharpen(element, shift);
};

export const stopMotionOf = (element: HTMLElement) => {
  for (const animation of element.getAnimations()) {
    animation.cancel();
  }
};

export const springBack = (element: HTMLElement) => {
  const { translate } = getComputedStyle(element);
  return element.animate([{ translate }, { translate: "none" }], {
    duration: standard,
    easing: entering,
  });
};

export const glideFrom = (element: HTMLElement, x: number, y: number) => {
  if (isStill || (x === 0 && y === 0)) {
    return;
  }
  element.animate(
    [{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }],
    gliding
  );
};

export const growFrom = (
  element: HTMLElement,
  { width, height }: { width: number; height: number }
) => {
  if (isStill) {
    return;
  }
  const { borderRadius } = getComputedStyle(element);
  const top = element.offsetHeight - height;
  const right = element.offsetWidth - width;
  element.animate(
    [
      { clipPath: `inset(${top}px ${right}px 0 0 round ${borderRadius})` },
      { clipPath: `inset(0 0 0 0 round ${borderRadius})` },
    ],
    gliding
  );
};

export const shrinkPaperFrom = (element: HTMLElement, height: number) => {
  const { borderRadius } = getComputedStyle(element);
  element.animate(
    [
      {
        clipPath: `inset(calc(var(--spare) - ${height}px) 0 0 round ${borderRadius})`,
      },
      {},
    ],
    { ...gliding, pseudoElement: "::before" }
  );
};
