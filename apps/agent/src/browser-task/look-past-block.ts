import { Clock, Effect } from "effect";

import type { BrowserLook } from "../browser/browser-look.ts";
import { pageProblemOf } from "./page-problem.ts";
import type { PageProblem } from "./page-problem.ts";

const lookAgainAfterMillis = 1000;

export type BlockReason = Exclude<PageProblem, "page_error">;

export const blockReasonOf = (
  look: Pick<BrowserLook, "status" | "title" | "text">
): BlockReason | undefined => {
  const problem = pageProblemOf(look);
  return problem === "page_error" ? undefined : problem;
};

export const lookPastBlock = Effect.fnUntraced(function* lookPastBlock<Failure>(
  look: Effect.Effect<BrowserLook, Failure>,
  waitMillis: number
) {
  const waitUntil = (yield* Clock.currentTimeMillis) + waitMillis;
  let seen = yield* look;
  while (
    blockReasonOf(seen) !== undefined &&
    (yield* Clock.currentTimeMillis) < waitUntil
  ) {
    yield* Effect.sleep(lookAgainAfterMillis);
    seen = yield* look;
  }
  return seen;
});
