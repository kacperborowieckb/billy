import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";

import { Schedules } from "../src/schedule/schedules.ts";
import { agentOf } from "./mcp-approval-flow.ts";

export const seedDueScheduledTask = async (ownerId: string, prompt: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* seedEffect() {
        const schedules = yield* Schedules;
        yield* schedules.set({
          action: { _tag: "RunPrompt", prompt },
          setBy: "owner",
          dueAt: DateTime.subtract(yield* DateTime.now, { seconds: 5 }),
          sourceEventId: "seed-scheduled-task",
        });
      })
    )
  );
