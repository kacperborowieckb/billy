import type { Landscape } from "../landscape/landscape";
import type { Painting } from "../landscape/paintings";
import { listen } from "../scripts/media";
import { bringToLife } from "../scripts/scenery";

export const unit = (value: number) => Math.max(0, Math.min(1, value));

export const find = <T extends HTMLElement = HTMLElement>(
  selector: string,
  root: ParentNode = document
) => {
  const element = root.querySelector<T>(selector);
  if (!element) {
    throw new Error(`The page has no ${selector}`);
  }
  return element;
};

export const findAll = <T extends HTMLElement = HTMLElement>(
  selector: string,
  root: ParentNode = document
) => [...root.querySelectorAll<T>(selector)];

export const onScroll = (update: () => void) => {
  listen(window, "scroll", update);
  listen(window, "resize", update);
  update();
};

export const paintBackdrop = async (
  host: HTMLElement,
  paintings: readonly Painting[],
  place: (landscape: Landscape) => void
) => {
  const landscape = await bringToLife(host, { paintings });
  if (landscape) {
    document.documentElement.classList.add("is-living");
    onScroll(() => place(landscape));
  }
};
