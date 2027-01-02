import { element, errorText, markLine, paragraph } from "./dom.ts";
import { feedbackView } from "./feedback-view.ts";
import { mapView } from "./map-view.ts";
import { runsView } from "./runs-view.ts";
import { tryView } from "./try-view.ts";
import type { LabView } from "./view.ts";

const firstView = runsView;

const views: readonly LabView[] = [firstView, feedbackView, mapView, tryView];

const placeOf = (id: string) => {
  const place = document.querySelector<HTMLElement>(`#${id}`);
  if (place === null) {
    throw new Error(`The page has no place ${id}`);
  }
  return place;
};

const linkOf = ({ id, title }: LabView, isCurrent: boolean) => {
  const link = element("a", { href: `#/${id}` }, title);
  if (isCurrent) {
    link.setAttribute("aria-current", "page");
  }
  return link;
};

let openings = 0;

const showCurrentView = async () => {
  openings += 1;
  const opening = openings;
  const [viewId, ...path] = location.hash
    .replace(/^#\//u, "")
    .split("/")
    .map(decodeURIComponent);
  const view = views.find(({ id }) => id === viewId) ?? firstView;
  placeOf("views").replaceChildren(
    ...views.map((listed) => linkOf(listed, listed === view))
  );
  const place = placeOf("view");
  place.replaceChildren(paragraph("Loading", "quiet"));
  const content = await view
    .open(path)
    .catch((error: unknown) => markLine(errorText(error)));
  if (opening === openings) {
    place.replaceChildren(content);
    scrollTo(0, 0);
  }
};

addEventListener("hashchange", showCurrentView);
await showCurrentView();
