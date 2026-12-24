import type { LivePageEvent } from "./live-page.ts";
import { livePageEventName } from "./live-page.ts";
import type { PageSources } from "./page-drawing.ts";
import { linksOfSource } from "./page-links.ts";

export { updateNotStarted, wordsOfUpdate } from "./page-update.ts";
export { livePageDocument } from "./render-page.ts";

export const appPageListener = `window.addEventListener(${JSON.stringify(livePageEventName)}, ({ detail }) => { window.ReactNativeWebView.postMessage(JSON.stringify(detail)); }); true;`;

export const showSourcesScript = (sources: PageSources) =>
  `window.billyPage.showSources(${JSON.stringify(sources)}); true;`;

const addressesOfThePage: ReadonlySet<string> = new Set([
  "about:blank",
  "about:srcdoc",
]);

export const staysInThePage = (address: string) =>
  addressesOfThePage.has(address);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

const parsed = (message: string): unknown => {
  try {
    return JSON.parse(message);
  } catch {
    return undefined;
  }
};

export const appPageEventOf = (message: string): LivePageEvent | undefined => {
  const event = parsed(message);
  if (!isRecord(event)) {
    return undefined;
  }
  if (event["_tag"] === "OpenLink" && typeof event["url"] === "string") {
    return { _tag: "OpenLink", url: event["url"] };
  }
  return event["_tag"] === "PageDrawn"
    ? { _tag: "PageDrawn", problems: [] }
    : undefined;
};

export const isLinkOfSources = (sources: PageSources, url: string) =>
  Object.values(sources).some((source) => linksOfSource(source).includes(url));
