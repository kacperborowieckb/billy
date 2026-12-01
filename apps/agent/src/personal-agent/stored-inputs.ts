import type { JSONValue, ModelMessage } from "ai";
import { Effect } from "effect";

import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { assistantPartsOf, isToolCall } from "./tool-steps.ts";
import { TurnProgress } from "./turn-progress.ts";

export const storedInputsOf = (
  tools: AgentTools,
  steps: readonly ModelMessage[]
) =>
  Effect.all(
    steps
      .flatMap((message) => assistantPartsOf(message).filter(isToolCall))
      .flatMap((call) => {
        const tool = Object.hasOwn(tools, call.toolName)
          ? tools[call.toolName]
          : undefined;
        return tool === undefined
          ? []
          : [
              tool
                .storedInputOf(call.input)
                .pipe(
                  Effect.map(
                    (input) => [call.toolCallId, input] as [string, JSONValue]
                  )
                ),
            ];
      })
  ).pipe(Effect.map((entries) => new Map(entries)));

export const keepStoredInputs = Effect.fnUntraced(function* keepStoredInputs(
  tools: AgentTools,
  eventId: string,
  steps: readonly ModelMessage[]
) {
  const progress = yield* TurnProgress;
  yield* progress.keepStoredInputs(
    eventId,
    yield* storedInputsOf(tools, steps)
  );
});
