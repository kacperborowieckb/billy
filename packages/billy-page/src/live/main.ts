import type { LivePageEvent, ShowSources } from "../live-page.ts";
import { livePageEventName } from "../live-page.ts";
import type { PageSources } from "../page-drawing.ts";
import { linksBySource } from "../page-links.ts";

const links: Record<string, readonly string[]> = JSON.parse(
  document.querySelector("#page-links")?.textContent ?? "{}"
);

let isDrawn = false;
let waitingSources: PageSources = {};

const bodyWindow = () => document.querySelector("iframe")?.contentWindow;

const tellSurroundings = (detail: LivePageEvent) => {
  window.dispatchEvent(new CustomEvent(livePageEventName, { detail }));
};

const sendSources = (sources: PageSources) => {
  bodyWindow()?.postMessage(
    { _tag: "ShowSources", sources } satisfies ShowSources,
    "*"
  );
};

const isLinkOfData = (url: unknown): url is string =>
  Object.values(links).some((known) => known.some((link) => link === url));

const handleBodyMessage = (message: LivePageEvent | undefined) => {
  if (message?._tag === "OpenLink" && isLinkOfData(message.url)) {
    tellSurroundings({ _tag: "OpenLink", url: message.url });
  }
  if (message?._tag === "PageDrawn") {
    if (!isDrawn) {
      isDrawn = true;
      if (Object.keys(waitingSources).length > 0) {
        sendSources(waitingSources);
      }
    }
    tellSurroundings({ _tag: "PageDrawn", problems: message.problems });
  }
};

window.addEventListener("message", ({ source, data }) => {
  if (source !== null && source === bodyWindow()) {
    handleBodyMessage(data);
  }
});

window.billyPage = {
  showSources: (sources) => {
    Object.assign(links, linksBySource(sources));
    if (isDrawn) {
      sendSources(sources);
    } else {
      waitingSources = { ...waitingSources, ...sources };
    }
  },
};
