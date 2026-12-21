import { createSegments } from "./segments";

const middleOfTheScreen = "-45% 0px -55% 0px";
const behindTheBar = "0px 0px -99% 0px";
const darkPlaces = "[data-night], [data-dark]";

const followSections = (links: readonly HTMLAnchorElement[]) => {
  const list = links[0]?.parentElement;
  if (!list) {
    return;
  }
  const pick = createSegments(list);
  const linkTo = new Map<Element, HTMLAnchorElement>();
  const onScreen = new Set<Element>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) {
          onScreen.add(target);
        } else {
          onScreen.delete(target);
        }
      }
      const [section] = onScreen;
      const current = section && linkTo.get(section);
      for (const link of links) {
        if (link === current) {
          link.setAttribute("aria-current", "location");
        } else {
          link.removeAttribute("aria-current");
        }
      }
      pick(current);
    },
    { rootMargin: middleOfTheScreen }
  );
  for (const link of links) {
    const section = document.querySelector(link.hash);
    if (section) {
      linkTo.set(section, link);
      observer.observe(section);
    }
  }
};

const followBackground = (masthead: HTMLElement) => {
  const behind = new Set<Element>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) {
          behind.add(target);
        } else {
          behind.delete(target);
        }
      }
      masthead.classList.toggle("is-covering", behind.size > 0);
      masthead.classList.toggle(
        "is-night",
        [...behind].some((element) => element.matches(darkPlaces))
      );
    },
    { rootMargin: behindTheBar }
  );
  for (const place of document.querySelectorAll(
    `${darkPlaces}, [data-rise], [data-covers]`
  )) {
    observer.observe(place);
  }
};

export const startMasthead = () => {
  const masthead = document.querySelector<HTMLElement>("[data-masthead]");
  if (!masthead) {
    return;
  }
  const update = () =>
    masthead.classList.toggle("is-scrolled", window.scrollY > 8);
  window.addEventListener("scroll", update, { passive: true });
  update();

  followSections([...masthead.querySelectorAll<HTMLAnchorElement>(".link")]);

  followBackground(masthead);
};
