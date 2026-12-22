import { isDeepStrictEqual } from "node:util";

import { Effect } from "effect";

import type { ReviewJob } from "../../src/personal-agent/storage-values.ts";
import { flowCheck } from "./flow-checks.ts";
import type { FlowRun } from "./flow-run.ts";

type ReviewedRequests =
  | readonly string[]
  | { readonly privateAdditions: readonly string[] };

const reviewOf = (job: ReviewJob, ownerRequest: string) => ({
  tool: "call_mcp_tool",
  job,
  currentTexts: [ownerRequest],
});

const wantedReviewsOf = (reviewed: ReviewedRequests) =>
  "privateAdditions" in reviewed
    ? reviewed.privateAdditions.map((request) =>
        reviewOf("private_addition", request)
      )
    : reviewed.map((request) => reviewOf("lasting_card", request));

export const expectReviews =
  (run: FlowRun, step: string, reviewed: ReviewedRequests) =>
  <Value, Failure, Services>(work: Effect.Effect<Value, Failure, Services>) =>
    Effect.gen(function* expectReviewsEffect() {
      const before = run.reviews().length;
      const value = yield* work;
      const wanted = wantedReviewsOf(reviewed);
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
