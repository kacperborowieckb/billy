import { Effect, Layer, Schema } from "effect";

import { fixedTurnTrust } from "../approval/turn-trust.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import { ReviewFailed } from "./review-failed.ts";
import {
  FocusReviewRequestSchema,
  ReviewRequestSchema,
} from "./review-request.ts";
import type { FocusReviewRequest, ReviewRequest } from "./review-request.ts";
import {
  focusReviewerInstructions,
  reviewerInstructions,
} from "./reviewer-instructions.ts";
import { ReviewAnswerSchema, Reviewer } from "./reviewer.ts";

const encodeRequest = Schema.encodeSync(
  Schema.fromJsonString(ReviewRequestSchema)
);

const encodeFocusRequest = Schema.encodeSync(
  Schema.fromJsonString(FocusReviewRequestSchema)
);

const decodeAnswer = Schema.decodeUnknownEffect(
  Schema.fromJsonString(ReviewAnswerSchema)
);

const modelFailed = () => new ReviewFailed({ cause: "model_failed" });

const makeModelReviewer = Effect.gen(function* makeModelReviewerEffect() {
  const gateway = yield* ModelGateway;

  const answerOf = (
    system: string,
    content: string,
    eventId: string | undefined
  ) =>
    gateway
      .generate({
        task: "auto_review",
        ...(eventId === undefined ? {} : { eventId }),
        system,
        messages: [{ role: "user", content }],
        trust: fixedTurnTrust("untrusted"),
        approvalMode: "Unavailable",
        stepLimit: 1,
      })
      .pipe(
        Effect.mapError(modelFailed),
        Effect.flatMap((reply) =>
          decodeAnswer(reply.text.trim()).pipe(
            Effect.mapError(() => new ReviewFailed({ cause: "invalid_answer" }))
          )
        )
      );

  const review = (request: ReviewRequest, eventId?: string) =>
    answerOf(reviewerInstructions, encodeRequest(request), eventId);

  const reviewFocus = (request: FocusReviewRequest, eventId?: string) =>
    answerOf(focusReviewerInstructions, encodeFocusRequest(request), eventId);

  return { review, reviewFocus };
});

export const modelReviewerLayer = Layer.effect(Reviewer, makeModelReviewer);
