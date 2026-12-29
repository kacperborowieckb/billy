import { Clock, Effect } from "effect";

import type { BrowserLook } from "../browser/browser-look.ts";
import { pageProblemOf } from "./page-problem.ts";
import type { PageProblem, SeenText } from "./page-problem.ts";

const lookAgainAfterMillis = 1000;

export type BlockReason = Exclude<PageProblem, "page_error">;

export const blockReasonOf = (look: SeenText): BlockReason | undefined => {
  const problem = pageProblemOf(look);
  return problem === "page_error" ? undefined : problem;
};

const showsNoPageYet = (look: SeenText) =>
  blockReasonOf(look) !== undefined || look.text.trim() === "";

export const lookPastBlock = Effect.fnUntraced(function* lookPastBlock<Failure>(
  look: Effect.Effect<BrowserLook, Failure>,
  waitMillis: number
) {
  const waitUntil = (yield* Clock.currentTimeMillis) + waitMillis;
  let seen = yield* look;
  if (blockReasonOf(seen) === undefined) {
    return seen;
  }
  while (showsNoPageYet(seen) && (yield* Clock.currentTimeMillis) < waitUntil) {
    yield* Effect.sleep(lookAgainAfterMillis);
    seen = yield* look;
  }
  return seen;
});
