import { Effect } from "effect";

import { tracedValueSourcesOf } from "../approval/deciding-values.ts";
import type { TracedValueSource } from "../approval/deciding-values.ts";
import type { AgentTool } from "./agent-tool.ts";

export interface ObservedCall {
  readonly tool: AgentTool;
  readonly toolCallId: string;
  readonly input: unknown;
  readonly ownerWords: string | undefined;
}

export interface ValueSourceLog {
  readonly observe: (call: ObservedCall) => Effect.Effect<void>;
  readonly sourcesOf: (
    toolCallId: string
  ) => readonly TracedValueSource[] | undefined;
}

export const makeValueSourceLog = (): ValueSourceLog => {
  const observed = new Map<string, readonly TracedValueSource[]>();
  return {
    observe: ({ tool, toolCallId, input, ownerWords }) =>
      tool.decidingValuesOf === undefined || tool.callClassOf(input) === "Read"
        ? Effect.void
        : tool.decidingValuesOf(input).pipe(
            Effect.filterOrElse(
              (decidingArguments) => decidingArguments.length === 0,
              (decidingArguments) =>
                Effect.sync(() => {
                  observed.set(
                    toolCallId,
                    tracedValueSourcesOf(decidingArguments, ownerWords)
                  );
                })
            ),
            Effect.asVoid,
            Effect.catchCause((cause) =>
              Effect.logWarning("A value source was not traced", cause)
            )
          ),
    sourcesOf: (toolCallId) => observed.get(toolCallId),
  };
};
