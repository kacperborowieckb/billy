import { eq } from "drizzle-orm";
import { Effect } from "effect";

import { forgottenText } from "../forget/forget-stub.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { modelCallTraces } from "./trace-storage-schema.ts";

export const removeModelCallContent = Effect.fnUntraced(
  function* removeModelCallContent(
    database: AgentStorage["Service"]["database"]
  ) {
    const removed = yield* database
      .update(modelCallTraces)
      .set({ content: forgottenText, removedByForget: true })
      .where(eq(modelCallTraces.removedByForget, false))
      .returning({ sequence: modelCallTraces.sequence });
    return removed.length === 0
      ? []
      : [
          {
            store: "model_call_traces",
            treatment: "redact",
            rows: removed.length,
          },
        ];
  }
);
