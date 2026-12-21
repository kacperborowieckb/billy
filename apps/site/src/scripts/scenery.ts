import { springValue } from "motion";

import { createLandscape } from "../landscape/landscape";
import type { Landscape, LandscapeOptions } from "../landscape/landscape";
import { listen, movingQuery } from "./media";
import { springs } from "./springs";
import { isReduced, whenActive } from "./watch";

const wakeSpacing = 64;

const leaveWakes = (
  host: HTMLElement,
  canvas: HTMLElement,
  landscape: Landscape
) => {
  let lastX = 0;
  let lastY = 0;
  const drop = (event: PointerEvent) => {
    const { left, top } = canvas.getBoundingClientRect();
    lastX = event.clientX;
    lastY = event.clientY;
    landscape.ripple(event.clientX - left, event.clientY - top);
  };
  listen(host, "pointermove", (event) => {
    const moved = Math.hypot(event.clientX - lastX, event.clientY - lastY);
    if (event.pointerType !== "touch" && moved > wakeSpacing) {
      drop(event);
    }
  });
  listen(host, "pointerdown", drop);
};

const followLantern = (
  host: HTMLElement,
  canvas: HTMLElement,
  landscape: Landscape
) => {
  const x = springValue<number>(0, springs.pointer);
  const y = springValue<number>(0, springs.pointer);
  const glow = springValue<number>(0, springs.pointer);
  x.on("change", (value) => landscape.lanternX.set(value));
  y.on("change", (value) => landscape.lanternY.set(value));
  glow.on("change", (value) => landscape.lanternGlow.set(Math.max(0, value)));
  listen(host, "pointermove", (event) => {
    const { left, top } = canvas.getBoundingClientRect();
    x.set(event.clientX - left);
    y.set(event.clientY - top);
    glow.set(1);
  });
  listen(host, "pointerleave", () => glow.set(0));
};

const whenMotionIsWelcome = () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  if (!isReduced()) {
    resolve(undefined);
  }
  window
    .matchMedia(movingQuery)
    .addEventListener("change", () => resolve(undefined), { once: true });
  return promise;
};

const whenNearby = (host: HTMLElement) => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (entry?.isIntersecting) {
        observer.disconnect();
        resolve(undefined);
      }
    },
    { rootMargin: "100%" }
  );
  observer.observe(host);
  return promise;
};

export const bringToLife = async (
  host: HTMLElement,
  options: LandscapeOptions
): Promise<Landscape | undefined> => {
  const canvas = host.querySelector<HTMLCanvasElement>("[data-landscape]");
  if (!canvas) {
    return;
  }
  await whenMotionIsWelcome();
  await whenNearby(host);
  const landscape = await createLandscape(canvas, options);
  if (!landscape) {
    return;
  }
  leaveWakes(host, canvas, landscape);
  if (options.isNight) {
    followLantern(host, canvas, landscape);
  }
  whenActive(host);
  whenActive(canvas, (active) => landscape.setRunning(active));
  return landscape;
};
