export const startParallaxFallback = () => {
  if (
    CSS.supports(
      "(animation-timeline: view()) and (animation-range: exit-crossing 0% exit-crossing 100%)"
    )
  ) {
    return;
  }

  const river = document.querySelector<HTMLElement>(".hero .river");
  const panels = [...document.querySelectorAll<HTMLElement>(".landscape")];
  if (!(river || panels.length)) {
    return;
  }

  const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");
  let frame = 0;
  const update = () => {
    frame = 0;
    const viewport = window.innerHeight;
    const height = river?.parentElement?.offsetHeight;
    const offsets = panels.map((panel) => {
      const rect = panel.getBoundingClientRect();
      const progress = (viewport - rect.top) / (viewport + rect.height);
      return Math.max(-1, Math.min(1, (progress - 0.5) / 0.35));
    });
    if (river && height) {
      const progress = Math.max(0, Math.min(1, window.scrollY / height));
      river.style.setProperty("--river-progress", String(progress));
    }
    for (const [index, panel] of panels.entries()) {
      panel.style.setProperty("--landscape-offset", String(offsets[index]));
    }
  };
  const schedule = () => {
    if (!frame) {
      frame = requestAnimationFrame(update);
    }
  };
  const sync = () => {
    if (motion.matches) {
      window.addEventListener("scroll", schedule, { passive: true });
      window.addEventListener("resize", schedule);
      schedule();
    } else {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };
  motion.addEventListener("change", sync);
  sync();
};
