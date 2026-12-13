import { Effect, Option, Schema } from "effect";

import { outcomeLabels } from "../personal-agent/storage-values.ts";
import { closingObjectOf } from "./closing-object.ts";

const OutcomeReviewAnswerSchema = Schema.fromJsonString(
  Schema.Struct({
    message: Schema.String,
    label: Schema.Literals(outcomeLabels),
  })
);

const decodeAnswer = Schema.decodeUnknownEffect(OutcomeReviewAnswerSchema);

export const labelOfAnswer = (answer: string, id: string) =>
  decodeAnswer(closingObjectOf(answer)).pipe(
    Effect.option,
    Effect.map(Option.filter(({ message }) => message === id)),
    Effect.map(Option.map(({ label }) => label))
  );
