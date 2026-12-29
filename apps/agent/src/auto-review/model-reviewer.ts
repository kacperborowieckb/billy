import type { ModelMessage } from "ai";
import { Effect, Layer, Schema } from "effect";

import { closingObjectOf } from "../model-gateway/closing-object.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import {
  tracedInputOf,
  tracedMessageOf,
} from "../tracing/outside-read-traces.ts";
import { ReviewFailed } from "./review-failed.ts";
import { ReviewRequestSchema } from "./review-request.ts";
import type { ReviewRequest } from "./review-request.ts";
import {
  grantTextReviewerInstructions,
  lastingCardReviewerInstructions,
  privateAdditionReviewerInstructions,
} from "./reviewer-instructions.ts";
import {
  GrantTextAnswerSchema,
  LastingCardAnswerSchema,
  PrivateAdditionAnswerSchema,
  Reviewer,
} from "./reviewer.ts";
import type { ReviewAnswer } from "./reviewer.ts";

const encodeRequest = Schema.encodeSync(
  Schema.fromJsonString(ReviewRequestSchema)
);

interface ReviewJobOfModel<Answer extends ReviewAnswer> {
  readonly instructions: string;
  readonly answerSchema: Schema.Codec<Answer, Answer>;
}

const grantTextJob: ReviewJobOfModel<typeof GrantTextAnswerSchema.Type> = {
  instructions: grantTextReviewerInstructions,
  answerSchema: GrantTextAnswerSchema,
};

const lastingCardJob: ReviewJobOfModel<typeof LastingCardAnswerSchema.Type> = {
  instructions: lastingCardReviewerInstructions,
  answerSchema: LastingCardAnswerSchema,
};

const privateAdditionJob: ReviewJobOfModel<
  typeof PrivateAdditionAnswerSchema.Type
> = {
  instructions: privateAdditionReviewerInstructions,
  answerSchema: PrivateAdditionAnswerSchema,
};

const reviewMessageOf = (request: ReviewRequest): ModelMessage => ({
  role: "user",
  content: encodeRequest(request),
});

const tracedRequestOf = ({
  plannedCall: { tool, input },
  ...request
}: ReviewRequest): ReviewRequest => ({
  ...request,
  plannedCall: { tool, input: tracedInputOf(tool, input) },
});

const makeModelReviewer = Effect.gen(function* makeModelReviewerEffect() {
  const gateway = yield* ModelGateway;

  const answerOf =
    <Answer extends ReviewAnswer>({
      instructions,
      answerSchema,
    }: ReviewJobOfModel<Answer>) =>
    (request: ReviewRequest, eventId?: string) =>
      gateway
        .generate({
          task: "auto_review",
          ...(eventId === undefined ? {} : { eventId }),
          system: instructions,
          messages: [reviewMessageOf(request)],
          tracedForm: {
            messages: [reviewMessageOf(tracedRequestOf(request))],
            responseOf: tracedMessageOf,
          },
          stepLimit: 1,
        })
        .pipe(
          Effect.mapError(
            (failure) =>
              new ReviewFailed({
                cause: "model_failed",
                ...(failure._tag === "ModelUnavailable"
                  ? { modelCall: failure }
                  : {}),
              })
          ),
          Effect.flatMap((reply) =>
            Schema.decodeUnknownEffect(Schema.fromJsonString(answerSchema))(
              closingObjectOf(reply.text)
            ).pipe(
              Effect.mapError(
                () => new ReviewFailed({ cause: "invalid_answer" })
              )
            )
          )
        );

  return {
    reviewGrantText: answerOf(grantTextJob),
    reviewLastingCard: answerOf(lastingCardJob),
    reviewPrivateAddition: answerOf(privateAdditionJob),
  };
});

export const modelReviewerLayer = Layer.effect(Reviewer, makeModelReviewer);
