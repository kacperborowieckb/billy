import { animate } from "motion";

import { paintings } from "../landscape/paintings";
import { bringToLife } from "../scripts/scenery";
import { talks } from "./talks";
import type { Place } from "./talks";

const flowSeconds = 1.9;

const talkPlaces = talks.map(({ place }) => place);

export const createFlow = (
  host: HTMLElement,
  places: readonly Place[] = talkPlaces
) => {
  let current = 0;
  let begin: ((from: number, to: number) => void) | undefined;

  const start = async () => {
    const landscape = await bringToLife(host, {
      paintings: places.map((place) => paintings[place]),
    });
    if (!landscape) {
      return;
    }
    host.classList.add("is-living");
    landscape.setRoute([current]);
    begin = (from, to) => {
      landscape.setRoute([from, to]);
      landscape.position.jump(0);
      animate(landscape.position, 1, {
        duration: flowSeconds,
        ease: [0.45, 0, 0.25, 1],
      });
    };
  };
  start();

  return (next: number) => {
    if (next === current) {
      return;
    }
    const from = current;
    current = next;
    host.dataset.place = places[next];
    begin?.(from, next);
  };
};
