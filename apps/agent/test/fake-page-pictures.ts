import type {
  PageDrawing,
  PageProblem,
  PageTable,
} from "@repo/billy-page/drawing";
import { Effect, Layer } from "effect";

import { PageNotDrawn } from "../src/billy-page/page-not-drawn.ts";
import { PagePictures, phoneScreen } from "../src/billy-page/page-pictures.ts";
import type {
  PagePictureRequest,
  PageScreen,
} from "../src/billy-page/page-pictures.ts";

const freshState = () => ({
  documents: [] as string[],
  screens: [] as PageScreen[],
  height: phoneScreen.height as number,
  problems: [] as readonly PageProblem[],
  hasNoTable: false,
  fails: false,
});

const state = freshState();

export const fakePictureMillis = 3_600_000;

export const fakePagePictures = {
  get documents(): readonly string[] {
    return state.documents;
  },
  get screens(): readonly PageScreen[] {
    return state.screens;
  },
  beTall: (height: number) => {
    state.height = height;
  },
  findProblems: (problems: readonly PageProblem[]) => {
    state.problems = problems;
  },
  showNoTable: () => {
    state.hasNoTable = true;
  },
  fail: () => {
    state.fails = true;
  },
  reset: () => {
    Object.assign(state, freshState());
  },
};

const drawingIn = (document: string): PageDrawing =>
  JSON.parse(
    /id="page-drawing">(?<drawing>.*?)<\/script>/su.exec(document)?.groups?.[
      "drawing"
    ] ?? "null"
  );

const shownIn = (document: string) =>
  JSON.stringify(drawingIn(document).sources);

export const fakeFileStarts = { pdf: "%PDF-1.4", picture: "PNG" } as const;

const fileShowing =
  (start: string) =>
  (document: string): { bytes: Uint8Array } => ({
    bytes: new TextEncoder().encode(`${start} ${shownIn(document)}`),
  });

const tablesShowing = (document: string): { tables: readonly PageTable[] } => ({
  tables: state.hasNoTable
    ? []
    : Object.values(drawingIn(document).sources).map(({ label, data }) => ({
        name: label,
        rows: [["Values"], [JSON.stringify(data)]],
      })),
});

const drawnAs =
  <Drawn extends object>(drawn: (document: string) => Drawn) =>
  ({ document, screen }: PagePictureRequest) =>
    Effect.gen(function* drawnAsEffect() {
      if (screen === undefined) {
        state.documents.push(document);
      } else {
        state.screens.push(screen);
      }
      if (state.fails) {
        return yield* new PageNotDrawn({
          reason: "request_failed",
          browserMillis: 0,
        });
      }
      return { ...drawn(document), browserMillis: fakePictureMillis };
    });

export const fakePagePicturesLayer = Layer.succeed(PagePictures, {
  draw: drawnAs(() => ({
    picture: Uint8Array.of(0xff, 0xd8, 0xff, 0xd9),
    problems: state.problems,
    height: state.height,
  })),
  print: drawnAs(fileShowing(fakeFileStarts.pdf)),
  drawWholePage: drawnAs(fileShowing(fakeFileStarts.picture)),
  readTables: drawnAs(tablesShowing),
});
