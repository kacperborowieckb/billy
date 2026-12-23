import { eq, sql } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { triggers } from "./trigger-schema.ts";

export const checkSoon = sql`${triggers.checkedSequence} + 1`;

export const lookAgainIn = Effect.fnUntraced(function* lookAgainIn(
  database: AgentStorage["Service"]["database"]
) {
  const now = DateTime.formatIso(yield* DateTime.now);
  yield* database
    .update(triggers)
    .set({
      failingSince: null,
      toldUnchecked: false,
      wakeSequence: checkSoon,
      nextPollAt: sql`CASE WHEN ${triggers.nextPollAt} IS NULL THEN NULL ELSE ${now} END`,
    })
    .where(eq(triggers.state, "active"));
});
