import { eq, max } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import type { MemoryCursor } from "./memory-cursor.ts";
import { nightReviewStepStates } from "./night-review-schema.ts";

export const passMessagesReceivedBeforeForget = Effect.fnUntraced(
  function* passMessagesReceivedBeforeForget() {
    const { database } = yield* AgentStorage;
    const [newest] = yield* database
      .select({ sequence: max(inboxEvents.sequence) })
      .from(inboxEvents);
    const cursor: MemoryCursor = { messages: newest?.sequence ?? 0 };
    yield* database
      .update(nightReviewStepStates)
      .set({ cursor, failedNights: 0, failedInputEnd: null })
      .where(eq(nightReviewStepStates.step, "memory"));
  }
);
