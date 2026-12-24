import type { LivePageEvent } from "../live-page.ts";
import { isCopy } from "./copy-mode.ts";

const anchors = "a, area";

const mathMarkup = "http://www.w3.org/1998/Math/MathML";

const linkAttributes = ["href", "xlink:href", "ping", "target", "download"];

const heldLinks = new WeakMap<Element, string>();

let knownLinks: ReadonlySet<string> = new Set();

export const knowLinks = (links: Iterable<string>) => {
  knownLinks = new Set(links);
};

const changesLink = (target: Element) =>
  /href/iu.test(target.getAttribute("attributeName") ?? "");

const holdLink = (target: Element) => {
  if (target.namespaceURI === mathMarkup) {
    target.removeAttribute("href");
  }
  if (!target.matches(anchors) || heldLinks.has(target)) {
    return;
  }
  const link =
    target.getAttribute("href") ?? target.getAttribute("xlink:href") ?? "";
  for (const name of linkAttributes) {
    target.removeAttribute(name);
  }
  if (knownLinks.has(link)) {
    heldLinks.set(target, link);
    target.setAttribute("href", isCopy ? link : "#");
  }
};

export const holdLinks = (drawn: DocumentFragment) => {
  for (const target of drawn.querySelectorAll("*")) {
    if (changesLink(target)) {
      target.remove();
    } else {
      holdLink(target);
    }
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
