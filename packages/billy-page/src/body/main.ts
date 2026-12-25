import type { LivePageEvent, ShowSources } from "../live-page.ts";
import type { PageDrawing, PageProblem, SourceData } from "../page-drawing.ts";
import { linksBySource } from "../page-links.ts";
import { isCopy } from "./copy-mode.ts";
import { drawPlaced, forgetPlaces } from "./draw-when-placed.ts";
import { fillNodes } from "./fill-layout.ts";
import { layoutOf } from "./layout-of.ts";
import { drawPageFoot } from "./page-foot.ts";
import { answerTaps, holdLinks, knowLinks } from "./page-links-on-tap.ts";
import { makePageMemory } from "./page-memory.ts";
import { tablesIn } from "./page-tables.ts";
import { hideRepeatedHeadings } from "./repeated-headings.ts";

const drawing: PageDrawing = JSON.parse(
  document.querySelector("#page-drawing")?.textContent ?? "null"
);

const layout = layoutOf(drawing.layout);
const memory = makePageMemory();
const main = document.querySelector("main") ?? document.body;
let { sources } = drawing;
let drawnWidth = 0;

const controlWithFocus = () => {
  const focused = document.querySelector<HTMLElement>(":focus");
  const control = focused?.dataset["control"] ?? focused?.id;
  const caret =
    focused instanceof HTMLInputElement ? focused.selectionStart : null;
  return () => {
    const next = [
      ...document.querySelectorAll<HTMLElement>("[data-control], [id]"),
    ].find(
      (candidate) =>
        Boolean(control) &&
        (candidate.dataset["control"] ?? candidate.id) === control
    );
    next?.focus({ preventScroll: true });
    if (next instanceof HTMLInputElement) {
      next.setSelectionRange(caret, caret);
    }
  };
};

const picturesAreReady = () =>
  Promise.allSettled([...document.images].map((image) => image.decode()));

const drawPage = async (width: number) => {
  const problems: PageProblem[] = [];
  const owner = { locale: drawing.locale, timeZone: drawing.timeZone };
  const scope: Record<string, SourceData> = Object.fromEntries(
    Object.entries(sources).map(([name, { data }]) => [name, data])
  );
  knowLinks(Object.values(linksBySource(sources)).flat());
  memory.startDrawing();
  forgetPlaces();
  const filled = layout.cloneNode(true) as DocumentFragment;
  fillNodes(
    { scope, owner, memory, report: (problem) => problems.push(problem) },
    filled
  );
  holdLinks(filled);
  const returnFocus = controlWithFocus();
  main.replaceChildren(filled);
  hideRepeatedHeadings(main);
  drawPlaced(main);
  returnFocus();
  drawPageFoot(sources, owner);
  await picturesAreReady();
  if (width !== drawnWidth) {
    return;
  }
  const { dataset, scrollHeight } = document.documentElement;
  if (isCopy) {
    dataset["tables"] = JSON.stringify(tablesIn(main));
  }
  dataset["drawnWidth"] = String(width);
  dataset["drawnHeight"] = String(scrollHeight);
  dataset["problems"] = JSON.stringify(problems);
  window.parent.postMessage(
    { _tag: "PageDrawn", problems } satisfies LivePageEvent,
    "*"
  );
};

window.addEventListener("message", ({ source, data }) => {
  const message: ShowSources | undefined = data;
  if (source === window.parent && message?._tag === "ShowSources") {
    sources = { ...sources, ...message.sources };
    void drawPage(drawnWidth);
  }
});

const drawAtNewWidth = () => {
  const { clientWidth } = document.documentElement;
  if (clientWidth > 0 && clientWidth !== drawnWidth) {
    drawnWidth = clientWidth;
    void drawPage(drawnWidth);
  }
};

answerTaps();
new ResizeObserver(drawAtNewWidth).observe(document.documentElement);
