import { Context, Effect, Schema } from "effect";

import type { ReviewJob } from "../personal-agent/storage-values.ts";
import { ReviewFailed } from "./review-failed.ts";
import type { ReviewRequest } from "./review-request.ts";

const NonBlankString = Schema.String.pipe(
  Schema.check(Schema.isPattern(/\S/u))
);

export const GrantTextAnswerSchema = Schema.Union([
  Schema.Struct({ answer: Schema.Literal("allow") }),
  Schema.Struct({ answer: Schema.Literal("ask"), reason: NonBlankString }),
]);

export type GrantTextAnswer = typeof GrantTextAnswerSchema.Type;

export const LastingCardAnswerSchema = Schema.Union([
  Schema.Struct({ answer: Schema.Literal("ask") }),
  Schema.Struct({ answer: Schema.Literal("refuse"), reason: NonBlankString }),
]);

export const PrivateAdditionAnswerSchema = GrantTextAnswerSchema;

export type PrivateAdditionAnswer = typeof PrivateAdditionAnswerSchema.Type;

export type LastingCardAnswer = typeof LastingCardAnswerSchema.Type;

export type ReviewAnswer = GrantTextAnswer | LastingCardAnswer;

export class Reviewer extends Context.Service<
  Reviewer,
  {
    readonly reviewGrantText: (
      request: ReviewRequest,
      eventId?: string
    ) => Effect.Effect<GrantTextAnswer, ReviewFailed>;
    readonly reviewLastingCard: (
      request: ReviewRequest,
      eventId?: string
    ) => Effect.Effect<LastingCardAnswer, ReviewFailed>;
    readonly reviewPrivateAddition: (
      request: ReviewRequest,
      eventId?: string
    ) => Effect.Effect<PrivateAdditionAnswer, ReviewFailed>;
  }
>()("Reviewer") {}

export const reviewWithin = <Answer extends ReviewAnswer>(
  timeoutMillis: number,
  review: Effect.Effect<Answer, ReviewFailed>
) =>
  review.pipe(
    Effect.timeoutOrElse({
      duration: timeoutMillis,
      orElse: () => Effect.fail(new ReviewFailed({ cause: "timed_out" })),
    })
  );

type ReviewOfJob = (
  reviewer: Reviewer["Service"],
  request: ReviewRequest,
  eventId?: string
) => Effect.Effect<ReviewAnswer, ReviewFailed>;

export const reviewOfJob: Readonly<Record<ReviewJob, ReviewOfJob>> = {
  grant_text: (reviewer, request, eventId) =>
    reviewer.reviewGrantText(request, eventId),
  lasting_card: (reviewer, request, eventId) =>
    reviewer.reviewLastingCard(request, eventId),
  private_addition: (reviewer, request, eventId) =>
    reviewer.reviewPrivateAddition(request, eventId),
};
