import { Effect } from "effect";

import type { Redactor } from "../tracing/redactor.ts";
import { tracedResponseOf } from "../tracing/step-response.ts";
import type { tracedRequestOf } from "../tracing/traced-request.ts";
import { stepsOf } from "./turn-record.ts";
import type { ModelOutcome } from "./turn-record.ts";

type TracedRequest = Effect.Success<ReturnType<typeof tracedRequestOf>>;

export const tracedPartsOf = Effect.fnUntraced(function* tracedPartsOf(
  { parts }: Pick<TracedRequest, "parts">,
  outcome: ModelOutcome,
  redactor: Redactor["Service"]
) {
  return {
    requestParts: parts,
    stepResponses: yield* Effect.forEach(
      stepsOf(outcome),
      ({ responseMessages, messagesAsSent = responseMessages }) =>
        tracedResponseOf(messagesAsSent, redactor)
    ),
  };
});
