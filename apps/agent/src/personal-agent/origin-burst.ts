import { Effect, Option } from "effect";

import type { PendingApproval } from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { Journal } from "../journal/journal.ts";
import type { Burst } from "./burst.ts";
import { Inbox } from "./inbox.ts";

export const burstOfTurn = Effect.fnUntraced(function* burstOfTurn(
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

const startOfRun = Effect.fnUntraced(function* startOfRun({
  origin,
  turnEventId,
}: PendingApproval) {
  if (origin._tag !== "BackgroundJobRun") {
    return turnEventId;
  }
  const job = yield* (yield* BackgroundJobs).byId(origin.jobId);
  return Option.match(job, {
    onNone: () => turnEventId,
    onSome: ({ startEventId }) => startEventId,
  });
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
    eventId = yield* startOfRun(answered.value);
  }
  return Option.none<Burst>();
});
