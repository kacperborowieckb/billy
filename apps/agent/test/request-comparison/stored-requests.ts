import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";

import type { ModelTask } from "../../src/model-gateway/model-provider.ts";
import { replayTurn } from "../../src/tracing/trace-replay.ts";
import type { TurnReplay } from "../../src/tracing/trace-replay.ts";
import { TurnTraces } from "../../src/tracing/turn-trace.ts";
import { agentOf } from "../forget-test-agent.ts";
import { bytesWhenSentAgain } from "./request-bytes.ts";
import type { StoredRequest } from "./request-comparison.ts";

const firstStepOf = async (
  task: ModelTask,
  replay: TurnReplay
): Promise<StoredRequest> => {
  const step = { task, step: "first" } as const;
  if (replay._tag === "Replayed") {
    return { ...step, bytes: await bytesWhenSentAgain(replay.request) };
  }
  return {
    ...step,
    problems:
      replay._tag === "PartsDiffer"
        ? replay.problems.map(({ part, reason }) => `${part} ${reason}`)
        : ["tool_definitions not stored"],
  };
};

const replaysOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* replaysOfEffect() {
        const stored = yield* (yield* TurnTraces).read;
        return yield* Effect.forEach(
          stored.flatMap(({ trace }) =>
            "request" in trace && trace.task !== "job_turn" ? [trace] : []
          ),
          (trace) =>
            Effect.gen(function* replayOfEffect() {
              const replay: TurnReplay = yield* replayTurn(trace);
              return { task: trace.task, replay };
            })
        );
      })
    )
  );

export const storedRequestsOf = async (ownerId: string) => {
  const replays = await replaysOf(ownerId);
  return Promise.all(
    replays.map(({ task, replay }) => firstStepOf(task, replay))
  );
};
