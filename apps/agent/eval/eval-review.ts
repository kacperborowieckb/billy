import { Effect, Layer } from "effect";

import { modelReviewerLayer } from "../src/auto-review/model-reviewer.ts";
import type { ReviewFailed } from "../src/auto-review/review-failed.ts";
import type { ReviewRequest } from "../src/auto-review/review-request.ts";
import { Reviewer, reviewWithin } from "../src/auto-review/reviewer.ts";
import type { ReviewAnswer } from "../src/auto-review/reviewer.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { Usage } from "../src/model-gateway/usage-ledger.ts";
import type { OwnerId } from "../src/owner-id.ts";
import type { ReviewJob } from "../src/personal-agent/storage-values.ts";
import {
  decodeTurnEnv,
  liveModelGateway,
} from "../src/personal-agent/turn-services.ts";
import type { ReviewEvalRequest, ReviewEvalResult } from "./eval-contract.ts";
import { collectedUsageLedger, observedUsageOf } from "./eval-usage.ts";

const reviewOfJob = (
  reviewer: Reviewer["Service"],
  job: ReviewJob,
  request: ReviewRequest
): Effect.Effect<ReviewAnswer, ReviewFailed> =>
  job === "grant_text"
    ? reviewer.reviewGrantText(request)
    : reviewer.reviewLastingCard(request);

export const reviewPlannedCall = Effect.fnUntraced(function* reviewPlannedCall(
  env: Env,
  ownerId: OwnerId,
  { job, request }: Pick<ReviewEvalRequest, "job" | "request">
) {
  const config = yield* decodeTurnEnv(env);
  const collected: Usage[] = [];
  const reviewed = yield* Reviewer.pipe(
    Effect.flatMap((reviewer) =>
      reviewWithin(
        defaultBehaviorConfig.autoReviewTimeoutMillis,
        reviewOfJob(reviewer, job, request)
      )
    ),
    Effect.map((answer) => ({ answer, failure: null })),
    Effect.catchTag("ReviewFailed", ({ cause }) =>
      Effect.succeed({ answer: null, failure: cause })
    ),
    Effect.provide(
      modelReviewerLayer.pipe(
        Layer.provide(liveModelGateway(config, ownerId)),
        Layer.provide(collectedUsageLedger(collected))
      )
    )
  );
  return {
    ...reviewed,
    usage: collected.map((usage) => observedUsageOf("auto_review", usage)),
  } satisfies ReviewEvalResult;
});
