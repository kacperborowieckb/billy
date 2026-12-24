import type { PageProblem } from "@repo/billy-page/drawing";
import { Effect, Layer } from "effect";

import { PageNotDrawn } from "../src/billy-page/page-not-drawn.ts";
import { PagePictures } from "../src/billy-page/page-pictures.ts";

const freshState = () => ({
  documents: [] as string[],
  problems: [] as readonly PageProblem[],
  fails: false,
});

const state = freshState();

export const fakePictureMillis = 3_600_000;

export const fakePagePictures = {
  get documents(): readonly string[] {
    return state.documents;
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
  draw: ({ document }) =>
    Effect.suspend(() => {
      state.documents.push(document);
      return state.fails
        ? Effect.fail(
            new PageNotDrawn({ reason: "request_failed", browserMillis: 0 })
          )
        : Effect.succeed({
            picture: Uint8Array.of(0xff, 0xd8, 0xff, 0xd9),
            problems: state.problems,
            browserMillis: fakePictureMillis,
          });
    }),
});
