import { isReduced } from "./watch";

document.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || isReduced() || !(event.target instanceof Element)) {
    return;
  }
  const scene = event.target.closest<HTMLElement>(
    ".hero,.vis.landscape,.show.landscape,.night"
  );
  if (
    !scene ||
    scene.querySelector(".living.is-live") ||
    event.target.closest(
      "a,button,.phone,.win,.copy,.side,.billy-figure,select"
    )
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
