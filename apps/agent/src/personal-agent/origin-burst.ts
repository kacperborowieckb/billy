import { Effect, Option } from "effect";

import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { PendingApproval } from "../approval/pending-approvals.ts";
import { Journal } from "../journal/journal.ts";
import type { Burst } from "./burst.ts";
import { Inbox } from "./inbox.ts";

const burstOfTurn = Effect.fnUntraced(function* burstOfTurn(
  turnEventId: string
) {
  const journal = yield* Journal;
  const inbox = yield* Inbox;
  const linkedEventIds = yield* journal.eventIdsAnsweredByTurn(turnEventId);
  const events = yield* inbox.ownerMessagesWithIds([
    turnEventId,
    ...linkedEventIds,
  ]);
  const turnEvent = events.find((event) => event.eventId === turnEventId);
  return turnEvent === undefined
    ? Option.none<Burst>()
    : Option.some<Burst>([
        turnEvent,
        ...events.filter((event) => event !== turnEvent),
      ]);
});

export const originBurstOf = Effect.fnUntraced(function* originBurstOf(
  turnEventId: string
) {
  const inbox = yield* Inbox;
  const pendingApprovals = yield* PendingApprovals;
  const visited = new Set<string>();
  let eventId = turnEventId;
  while (!visited.has(eventId)) {
    visited.add(eventId);
    const burst = yield* burstOfTurn(eventId);
    if (Option.isSome(burst)) {
      return burst;
    }
    const answeredApprovalId = yield* inbox.answeredApprovalIdOf(eventId);
    const answered = Option.isSome(answeredApprovalId)
      ? yield* pendingApprovals.byId(answeredApprovalId.value)
      : Option.none<PendingApproval>();
    if (Option.isNone(answered)) {
      return Option.none<Burst>();
    }
    eventId = answered.value.turnEventId;
  }
  return Option.none<Burst>();
});
