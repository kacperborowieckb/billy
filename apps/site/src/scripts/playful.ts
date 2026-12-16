import { isReduced } from "./watch";

const finePointer = matchMedia("(hover: hover) and (pointer: fine)");
const greeting = new WeakMap<Element, Animation>();

const greet = (target: EventTarget | null) => {
  if (isReduced() || !(target instanceof Element)) {
    return;
  }
  const billy =
    target.closest(".brand")?.querySelector(".wisp") ?? target.closest(".wisp");
  if (!billy || greeting.get(billy)?.playState === "running") {
    return;
  }
  if (
    billy.closest(".is-dots") ||
    billy
      .querySelector(".w-light")
      ?.getAnimations()
      .some((animation) => animation.playState === "running")
  ) {
    return;
  }
  const duration = 820;
  const easing = "cubic-bezier(.34,0,.24,1)";
  const hop = billy.animate(
    [
      { translate: "0 0", rotate: "0deg" },
      { translate: "0 -14%", rotate: "-10deg", offset: 0.27 },
      { translate: "0 -5%", rotate: "5deg", offset: 0.58 },
      { translate: "0 0", rotate: "0deg" },
    ],
    { duration, easing }
  );
  greeting.set(billy, hop);
  billy
    .querySelector(".w-left-fin")
    ?.animate(
      [
        { transform: "none" },
        { transform: "translate(-28px,-24px) rotate(25deg)" },
        { transform: "translate(-16px,-29px) rotate(75deg)" },
        { transform: "translate(-28px,-24px) rotate(25deg)" },
        { transform: "translate(-16px,-29px) rotate(75deg)" },
        { transform: "none" },
      ],
      { duration, easing }
    );
  const smile =
    'path("M-8 1C-7 -2 -4 -6 0 -6C4 -6 7 -2 8 1C9 4 5 6 3.5 3C2 0 1 -1 0 -1C-1 -1 -2 0 -3.5 3C-5 6 -9 4 -8 1Z")';
  for (const eye of billy.querySelectorAll(".w-eyes > path")) {
    eye.animate(
      [
        { offset: 0.26, d: smile },
        { offset: 0.68, d: smile },
      ],
      { duration, easing: "ease-in-out" }
    );
  }
};

document.addEventListener("pointerover", (event) => {
  if (
    !finePointer.matches ||
    event.pointerType === "touch" ||
    !(event.target instanceof Element)
  ) {
    return;
  }
  const host = event.target.closest(".brand,.wisp");
  if (
    host &&
    !(event.relatedTarget instanceof Node && host.contains(event.relatedTarget))
  ) {
    greet(host);
  }
});
document.addEventListener("focusin", (event) => greet(event.target));
document.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || isReduced() || !(event.target instanceof Element)) {
    return;
  }
  if (event.pointerType === "touch" || !finePointer.matches) {
    greet(event.target);
  }
  const scene = event.target.closest<HTMLElement>(
    ".hero,.vis.landscape,.show.landscape,.night"
  );
  if (
    !scene ||
    event.target.closest("a,button,.phone,.win,.copy,.side,.wisp,select")
  ) {
    return;
  }
  const bounds = scene.getBoundingClientRect();
  const y = event.clientY - bounds.top;
  if (y < bounds.height * 0.57) {
    return;
  }
  for (const delay of [0, 135]) {
    const ripple = document.createElement("i");
    ripple.className = "water-ring";
    ripple.style.left = `${event.clientX - bounds.left}px`;
    ripple.style.top = `${y}px`;
    scene.append(ripple);
    const spread = ripple.animate(
      [
        { transform: "scale(.15)", opacity: 0 },
        { opacity: 0.9, offset: 0.13 },
        { transform: "scale(1)", opacity: 0 },
      ],
      {
        duration: 930,
        delay,
        easing: "cubic-bezier(.21,.6,.35,1)",
        fill: "both",
      }
    );
    const remove = () => ripple.remove();
    spread.addEventListener("finish", remove, { once: true });
    spread.addEventListener("cancel", remove, { once: true });
  }
});
