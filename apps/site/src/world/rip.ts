import { frame } from "motion";

import { isReduced } from "../scripts/watch";
import {
  arrivalAt,
  catchUp,
  eased as ease,
  mix,
  stepAlong,
  walkAt,
  walkLegs,
} from "./pace";
import { find, findAll, unit } from "./scenes";

const places = 8;
const tornTop = 0.14;
const tornBottom = 0.77;
const ripStarts = 0.12;
const openingInViewports = 0.9;
const readingInViewports = 0.2;
const wordTravel = 0.24;
const floatTurns = 11;
const floatHeight = 9;
const daylight: Record<string, number> = { pines: 0.84, night: 0.56 };

const daylightAt = (sky?: HTMLElement) =>
  daylight[sky?.dataset.place ?? ""] ?? 1;

export const startRip = () => {
  const root = find("[data-rip]");
  const spots = (root.dataset.rip ?? "").split(" ").map(Number);
  const legs = walkLegs(spots);
  const stage = find("[data-stage]", root);
  const strip = find("[data-strip]", root);
  const above = find("[data-above]", root);
  const below = find("[data-below]", root);
  const skies = findAll("[data-sky]", root);
  const said = findAll("[data-said]", root);
  const opening = find("[data-opening]", root);
  const walker = find("[data-walker]", root);
  const masthead = find("[data-masthead]");

  const scrolled = () => -root.getBoundingClientRect().top / stage.clientHeight;
  let walked = scrolled();
  let drawnWidth = window.innerWidth;

  const draw = () => {
    const high = stage.clientHeight;
    const tear = above.offsetTop + above.offsetHeight;
    const top = Math.max(
      tornTop * high,
      masthead.getBoundingClientRect().bottom
    );
    const open = ease(ripStarts, openingInViewports, walked);
    const step = stepAlong(
      legs,
      walked - openingInViewports - readingInViewports
    );
    const index = Math.min(Math.floor(step), spots.length - 2);
    const share = arrivalAt(step - index);
    const walk = walkAt(step - index);
    const spot = mix(spots[index] ?? 0, spots[index + 1] ?? 0, walk);
    const middle =
      ((spot + 0.5) / places) * strip.clientWidth - window.innerWidth / 2;
    const float =
      Math.sin(spot * floatTurns) ** 2 * floatHeight * 4 * share * (1 - share);
    strip.style.transform = `translate3d(${-middle}px, 0, 0)`;
    strip.style.filter = `brightness(${mix(daylightAt(skies[index]), daylightAt(skies[index + 1]), share)})`;
    above.style.transform = `translate3d(0, ${open * (top - tear)}px, 0)`;
    below.style.transform = `translate3d(0, ${open * (tornBottom * high - tear)}px, 0)`;
    opening.style.opacity = String(1 - ease(0.3, 0.75, open));
    walker.style.transform = `translate3d(0, ${-float}px, 0)`;
    for (const [place, sky] of skies.entries()) {
      sky.style.opacity = String(
        place === 0 ? 1 : unit(index + share - place + 1)
      );
      const words = said[place];
      if (words) {
        const away = step - place;
        const strength = 1 - ease(0.32, 0.48, Math.abs(away));
        words.style.opacity = String(strength * ease(0.5, 0.95, open));
        words.style.transform = `translate3d(${-away * window.innerWidth * wordTravel}px, 0, 0)`;
      }
    }
  };

  frame.update(({ delta }) => {
    const goal = scrolled();
    const gap = goal - walked;
    const isResized = window.innerWidth !== drawnWidth;
    drawnWidth = window.innerWidth;
    if (goal < -2 || (Math.abs(gap) < 0.0002 && !isResized)) {
      return;
    }
    walked = isReduced() ? goal : walked + catchUp(gap, delta);
    frame.render(draw);
  }, true);
  draw();
};
