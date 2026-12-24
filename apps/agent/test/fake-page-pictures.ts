import type { PageProblem } from "@repo/billy-page/drawing";
import { Effect, Layer } from "effect";

import { PageNotDrawn } from "../src/billy-page/page-not-drawn.ts";
import { PagePictures, phoneScreen } from "../src/billy-page/page-pictures.ts";

const freshState = () => ({
  documents: [] as string[],
  tops: [] as number[],
  height: phoneScreen.height as number,
  problems: [] as readonly PageProblem[],
  fails: false,
});

const state = freshState();

export const fakePictureMillis = 3_600_000;

export const fakePagePictures = {
  get documents(): readonly string[] {
    return state.documents;
  },
  get tops(): readonly number[] {
    return state.tops;
  },
  beTall: (height: number) => {
    state.height = height;
  },
  findProblems: (problems: readonly PageProblem[]) => {
    state.problems = problems;
  },
  fail: () => {
    state.fails = true;
  },
  reset: () => {
    Object.assign(state, freshState());
  },
};

export const fakePagePicturesLayer = Layer.succeed(PagePictures, {
  draw: ({ document, top }) =>
    Effect.suspend(() => {
      if (top === undefined) {
        state.documents.push(document);
      } else {
        state.tops.push(top);
      }
      return state.fails
        ? Effect.fail(
            new PageNotDrawn({ reason: "request_failed", browserMillis: 0 })
          )
        : Effect.succeed({
            picture: Uint8Array.of(0xff, 0xd8, 0xff, 0xd9),
            problems: state.problems,
            height: state.height,
            browserMillis: fakePictureMillis,
          });
    }),
});
