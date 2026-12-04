import { DateTime, Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { forgetGuard } from "../personal-agent/forget-schema.ts";

export interface ForgetGuardOwner {
  readonly forgetId: string;
  readonly approvalId: string;
}

export const openForgetGuard = Effect.fnUntraced(function* openForgetGuard(
  guardOwner: ForgetGuardOwner
) {
  const { database } = yield* AgentStorage;
  const openedAt = DateTime.formatIso(yield* DateTime.now);
  yield* database
    .insert(forgetGuard)
    .values({ slot: 0, ...guardOwner, openedAt });
});

export const closeForgetGuard = Effect.fnUntraced(function* closeForgetGuard() {
  const { database } = yield* AgentStorage;
  yield* database.delete(forgetGuard);
});
