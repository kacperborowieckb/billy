import { Effect, Schema } from "effect";

import { fixedTurnTrust } from "../approval/turn-trust.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import { StyleWriterAnswerSchema } from "./style-writer-answer.ts";
import { StyleWriterFailed } from "./style-writer-failed.ts";
import { styleWriterInstructions } from "./style-writer-instructions.ts";
import { StyleWriterRequestSchema } from "./style-writer-request.ts";
import type { StyleWriterRequest } from "./style-writer-request.ts";

const encodeRequest = Schema.encodeSync(
  Schema.fromJsonString(StyleWriterRequestSchema)
);

const decodeAnswer = Schema.decodeUnknownEffect(
  Schema.fromJsonString(StyleWriterAnswerSchema)
);

interface StyleWriting {
  readonly eventId: string;
  readonly behavior: BehaviorConfig;
  readonly request: StyleWriterRequest;
}

export const writeStyleChanges = Effect.fnUntraced(function* writeStyleChanges({
  eventId,
  behavior,
  request,
}: StyleWriting) {
  const gateway = yield* ModelGateway;
  return yield* gateway
    .generate({
      task: "style_writer",
      eventId,
      system: styleWriterInstructions(behavior),
      messages: [{ role: "user", content: encodeRequest(request) }],
      trust: fixedTurnTrust("owner"),
      approvalMode: "Unavailable",
      stepLimit: 1,
    })
    .pipe(
      Effect.mapError(() => new StyleWriterFailed({ failure: "model_failed" })),
      Effect.flatMap((reply) =>
        decodeAnswer(reply.text.trim()).pipe(
          Effect.mapError(
            () => new StyleWriterFailed({ failure: "invalid_answer" })
          )
        )
      ),
      Effect.timeoutOrElse({
        duration: behavior.styleWriterTimeoutMillis,
        orElse: () =>
          Effect.fail(new StyleWriterFailed({ failure: "timed_out" })),
      })
    );
});
