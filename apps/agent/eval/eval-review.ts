import { Effect, Layer } from "effect";

import { modelReviewerLayer } from "../src/auto-review/model-reviewer.ts";
import {
  Reviewer,
  reviewOfJob,
  reviewWithin,
} from "../src/auto-review/reviewer.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { modelSecretsOf } from "../src/model-gateway/model-access.ts";
import type { Usage } from "../src/model-gateway/usage-ledger.ts";
import type { OwnerId } from "../src/owner-id.ts";
import {
  decodeTurnEnv,
  liveModelGateway,
} from "../src/personal-agent/turn-services.ts";
import { secretScrubberOf } from "../src/tracing/redactor.ts";
import type { ReviewEvalRequest, ReviewEvalResult } from "./eval-contract.ts";
import { collectedUsageLedger, observedUsageOf } from "./eval-usage.ts";
import { modelFailureDetail } from "./model-failure-detail.ts";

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
        reviewOfJob[job](reviewer, request)
      )
    ),
    Effect.map((answer) => ({ answer, failure: null })),
    Effect.catchTag("ReviewFailed", ({ cause, modelCall }) =>
      Effect.succeed({
        answer: null,
        failure: {
          cause,
          ...(modelCall === undefined
            ? {}
            : {
                detail: modelFailureDetail(
                  modelCall,
                  secretScrubberOf(modelSecretsOf(env)).redact
                ),
              }),
        },
      })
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
