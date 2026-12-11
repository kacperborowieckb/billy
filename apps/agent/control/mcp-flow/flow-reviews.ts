import { isDeepStrictEqual } from "node:util";

import { Effect } from "effect";

import { flowCheck } from "./flow-checks.ts";
import type { FlowRun } from "./flow-run.ts";

const lastingCardReviewOf = (ownerRequest: string) => ({
  tool: "call_mcp_tool",
  job: "lasting_card",
  currentTexts: [ownerRequest],
});

export const expectReviews =
  (run: FlowRun, step: string, reviewedRequests: readonly string[]) =>
  <Value, Failure, Services>(work: Effect.Effect<Value, Failure, Services>) =>
    Effect.gen(function* expectReviewsEffect() {
      const before = run.reviews().length;
      const value = yield* work;
      const wanted = reviewedRequests.map(lastingCardReviewOf);
      const used = run
        .reviews()
        .slice(before)
        .map(({ tool, job, currentTexts }) => ({ tool, job, currentTexts }));
      yield* flowCheck(
        `reviews of ${step}`,
        isDeepStrictEqual(used, wanted),
        `wanted ${JSON.stringify(wanted)}, the reviewer got ${JSON.stringify(used)}`
      );
      return value;
    });
