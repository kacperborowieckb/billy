import { livePageEventName } from "../live-page.ts";
import type { LivePageEvent } from "../live-page.ts";
import type { PageSource } from "../page-drawing.ts";
import { livePageDocument } from "../render-page.ts";
import {
  readCurrentSource,
  readLastValues,
  RequestRefusedError,
  startUpdate,
} from "./page-requests.ts";
import type { LastValues } from "./page-requests.ts";
import { appearanceInTelegram, tellTelegram } from "./telegram-app.ts";
import { updateBarOf } from "./update-bar.ts";

const notReadProblem = "I could not read the current value.";

const refusedStatuses: ReadonlySet<number> = new Set([401, 403, 404]);

const reasonOf = (error: unknown) =>
  error instanceof RequestRefusedError && refusedStatuses.has(error.status)
    ? "This page does not open here. Open it from the card in your own chat with Billy."
    : "The page did not open. Close it and tap Open again.";

const showReason = (reason: string) => {
  const line = document.querySelector("p");
  if (line !== null) {
    line.textContent = reason;
  }
};

const openLinkOf = (event: Event) => {
  const { detail } = event as CustomEvent<LivePageEvent>;
  if (detail._tag === "OpenLink") {
    tellTelegram("web_app_open_link", { url: detail.url });
  }
};

const showLivePage = async ({ drawing, update }: LastValues) => {
  const frame = document.createElement("iframe");
  frame.title = drawing.name;
  const appearance = appearanceInTelegram();
  frame.srcdoc = livePageDocument(drawing, appearance);
  const { promise: loaded, resolve } = Promise.withResolvers<Event>();
  frame.addEventListener("load", resolve, { once: true });
  document.title = drawing.name;
  if (appearance.theme !== undefined) {
    document.documentElement.dataset["theme"] = appearance.theme;
  }
  document
    .querySelector("p")
    ?.replaceWith(
      frame,
      ...(update === undefined ? [] : [updateBarOf(update, startUpdate)])
    );
  await loaded;
  const page = frame.contentWindow;
  if (page === null) {
    throw new Error("The live page has no window");
  }
  page.addEventListener(livePageEventName, openLinkOf);
  return page;
};

const currentOr = async (
  version: number,
  name: string,
  last: PageSource
): Promise<PageSource> => {
  try {
    return await readCurrentSource(version, name);
  } catch {
    return { ...last, problem: notReadProblem };
  }
};

const openPage = async () => {
  const opened = await readLastValues();
  const { version, drawing } = opened;
  const shown = showLivePage(opened);
  await Promise.all(
    Object.entries(drawing.sources).map(async ([name, last]) => {
      const current = await currentOr(version, name, last);
      const page = await shown;
      page.billyPage.showSources({ [name]: current });
    })
  );
};

const open = async () => {
  tellTelegram("web_app_ready");
  tellTelegram("web_app_expand");
  try {
    await openPage();
  } catch (error) {
    showReason(reasonOf(error));
  }
};

void open();
