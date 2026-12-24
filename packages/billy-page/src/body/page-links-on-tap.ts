import type { LivePageEvent } from "../live-page.ts";

const anchors = "a, area";

const mathMarkup = "http://www.w3.org/1998/Math/MathML";

const linkAttributes = ["href", "xlink:href", "ping", "target", "download"];

const heldLinks = new WeakMap<Element, string>();

let knownLinks: ReadonlySet<string> = new Set();

export const knowLinks = (links: Iterable<string>) => {
  knownLinks = new Set(links);
};

export const changesLink = (target: Element) =>
  /href/iu.test(target.getAttribute("attributeName") ?? "");

export const holdLink = (target: Element) => {
  if (target.namespaceURI === mathMarkup) {
    target.removeAttribute("href");
  }
  if (!target.matches(anchors)) {
    return;
  }
  const link =
    target.getAttribute("href") ?? target.getAttribute("xlink:href") ?? "";
  for (const name of linkAttributes) {
    target.removeAttribute(name);
  }
  if (knownLinks.has(link)) {
    heldLinks.set(target, link);
    target.setAttribute("href", "#");
  }
};

const askToOpen = (event: MouseEvent) => {
  const anchor = event
    .composedPath()
    .find((target) => target instanceof Element && target.matches(anchors));
  if (!(anchor instanceof Element)) {
    return;
  }
  event.preventDefault();
  const url = heldLinks.get(anchor);
  if (url !== undefined && event.type === "click" && event.isTrusted) {
    window.parent.postMessage(
      { _tag: "OpenLink", url } satisfies LivePageEvent,
      "*"
    );
  }
};

export const answerTaps = () => {
  document.addEventListener("click", askToOpen, true);
  document.addEventListener("auxclick", askToOpen, true);
};
