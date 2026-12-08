import { Effect, Option } from "effect";

import { tracedValueSourcesOf } from "../approval/deciding-values.ts";
import type { TracedValueSource } from "../approval/deciding-values.ts";
import type { ValueSource } from "../approval/value-source.ts";
import type { AgentTool } from "./agent-tool.ts";

export interface ObservedCall {
  readonly tool: AgentTool;
  readonly toolCallId: string;
  readonly input: unknown;
  readonly ownerWords: string | undefined;
}

export interface ValueSourceLog {
  readonly record: (
    toolCallId: string,
    sources: readonly TracedValueSource[]
  ) => void;
  readonly sourcesOf: (
    toolCallId: string
  ) => readonly TracedValueSource[] | undefined;
}

export const makeValueSourceLog = (): ValueSourceLog => {
  const recorded = new Map<string, readonly TracedValueSource[]>();
  return {
    record: (toolCallId, sources) => {
      if (sources.length > 0) {
        recorded.set(toolCallId, sources);
      }
    },
    sourcesOf: (toolCallId) => recorded.get(toolCallId),
  };
};

const valueSourcesOfCall = ({ tool, input, ownerWords }: ObservedCall) =>
  tool.decidingValuesOf === undefined || tool.callClassOf(input) === "Read"
    ? Effect.succeedSome<readonly TracedValueSource[]>([])
    : tool.decidingValuesOf(input).pipe(
        Effect.map((decidingArguments) =>
          Option.some(tracedValueSourcesOf(decidingArguments, ownerWords))
        ),
        Effect.catchCause(() =>
          Effect.logWarning("A value source was not read").pipe(
            Effect.as(Option.none<readonly TracedValueSource[]>())
          )
        )
      );

const callSourceOf = (
  sources: Option.Option<readonly TracedValueSource[]>,
  ownerWords: string | undefined
): ValueSource =>
  ownerWords !== undefined &&
  Option.isSome(sources) &&
  sources.value.every(({ source }) => source === "OwnerWords")
    ? "OwnerWords"
    : "Outside";

export const observedValueSourceOf = (
  call: ObservedCall,
  log: ValueSourceLog | undefined
): Effect.Effect<ValueSource> =>
  valueSourcesOfCall(call).pipe(
    Effect.map((sources) => {
      if (Option.isSome(sources)) {
        log?.record(call.toolCallId, sources.value);
      }
      return callSourceOf(sources, call.ownerWords);
    })
  );
