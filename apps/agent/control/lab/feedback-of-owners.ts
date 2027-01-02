import { Data, Effect, Schema } from "effect";

import { OwnerListSchema } from "../../src/edge/operator-contract.ts";
import { LabFeedbackListSchema } from "../../src/lab/lab-run-schema.ts";
import { operatorGet } from "../operator-request.ts";
import type { OperatorInstance } from "../operator-request.ts";

export class FeedbackNotRead extends Data.TaggedError("FeedbackNotRead")<{
  readonly path: string;
  readonly status: number;
}> {
  override get message() {
    return `The Worker answered ${this.status} for ${this.path}. An Instance from before /feedback has no route for it.`;
  }
}

const read = Effect.fnUntraced(function* read<Answer>(
  request: Parameters<typeof operatorGet>[0],
  schema: Schema.ConstraintDecoder<Answer>
) {
  const { path } = request;
  const response = yield* operatorGet(request);
  if (response.status !== 200) {
    return yield* new FeedbackNotRead({ path, status: response.status });
  }
  const answer = yield* Effect.promise(() => response.json());
  return Schema.decodeUnknownSync(schema)(answer);
});

export const feedbackOfOwners = Effect.fnUntraced(function* feedbackOfOwners({
  workerUrl,
  token,
}: OperatorInstance) {
  const instance = { workerUrl, token };
  const { owners } = yield* read(
    { ...instance, path: "/operator/owners", query: {} },
    OwnerListSchema
  );
  const ofEach = yield* Effect.forEach(
    owners.filter(({ status }) => status === "active"),
    ({ ownerId }) =>
      read(
        { ...instance, path: "/operator/lab/feedback", query: { ownerId } },
        LabFeedbackListSchema
      ).pipe(
        Effect.map(({ feedback }) =>
          feedback.map((sent) => ({ ownerId, ...sent }))
        )
      )
  );
  return ofEach
    .flat()
    .toSorted((left, right) => right.sentAt.localeCompare(left.sentAt));
});

export type OwnerFeedback = Effect.Success<
  ReturnType<typeof feedbackOfOwners>
>[number];
