import { asc, eq } from "drizzle-orm";
import { Effect, Schema } from "effect";

import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import { ModelMessageSchema } from "../model-gateway/model-message-schema.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { withChangedPlainText } from "../schema-text.ts";
import { withoutCallCopies } from "./step-response.ts";
import type { CallTexts, StepResponse } from "./step-response.ts";
import { traceStepResponses } from "./trace-storage-schema.ts";

const encodeMessages = Schema.encodeSync(
  Schema.fromJsonString(Schema.Array(ModelMessageSchema))
);

interface ResponsesOfTrace {
  readonly traceSequence: number;
  readonly eventId: string;
  readonly steps: readonly { readonly toolCalls: readonly CallTexts[] }[];
  readonly responses: readonly (StepResponse | undefined)[];
  readonly mask: TextMask | undefined;
}

const maskedJsonOf = (json: string, mask: TextMask | undefined) =>
  mask === undefined
    ? json
    : JSON.stringify(withChangedPlainText(JSON.parse(json), mask));

export const storeStepResponses = (
  database: AgentStorage["Service"]["database"],
  { traceSequence, eventId, steps, responses, mask }: ResponsesOfTrace
) =>
  Effect.forEach(
    responses.flatMap((response, index) =>
      response === undefined ? [] : [{ response, index }]
    ),
    ({ response, index }) =>
      database.insert(traceStepResponses).values({
        traceSequence,
        step: index + 1,
        eventId,
        hash: response.hash,
        messages: maskedJsonOf(
          encodeMessages(
            withoutCallCopies(response.messages, steps[index]?.toolCalls ?? [])
          ),
          mask
        ),
      }),
    { discard: true }
  );

export const storedStepResponsesOf = Effect.fnUntraced(
  function* storedStepResponsesOf(traceSequence: number) {
    const { database } = yield* AgentStorage;
    return yield* database
      .select()
      .from(traceStepResponses)
      .where(eq(traceStepResponses.traceSequence, traceSequence))
      .orderBy(asc(traceStepResponses.step));
  }
);
