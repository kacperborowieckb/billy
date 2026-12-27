import { DateTime, Effect, Option } from "effect";

import {
  approvalsDueToExpire,
  expireApproval,
} from "../approval/approval-expiry.ts";
import { expiredStatus } from "../approval/approval-status.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import { wakeJobOf } from "../background-job/job-owner-wait.ts";
import { settleExpiredFormCard } from "../form-send/form-cards.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "./agent-storage.ts";
import { editMessageOfApproval } from "./approval-message-edit.ts";
import { approvalStatusRowOf } from "./approval-status-row.ts";
import { Conversation } from "./conversation.ts";
import { recordApprovalAnswerMetric } from "./friction-metrics.ts";

const editKeyOf = (approval: PendingApproval) =>
  approval.reminderMessageIds === null
    ? approval.channelMessageId
    : approval.pendingApprovalId;

const oneApprovalOfEachMessage = (due: readonly PendingApproval[]) => [
  ...new Map(
    due.flatMap((approval) => {
      const key = editKeyOf(approval);
      return key === null ? [] : [[key, approval] as const];
    })
  ).values(),
];

const expireWithConversationEntry = Effect.fnUntraced(
  function* expireWithConversationEntry(
    approval: PendingApproval,
    now: DateTime.Utc
  ) {
    const { database } = yield* AgentStorage;
    const conversation = yield* Conversation;
    if (!(yield* expireApproval(database, approval, now))) {
      return Option.none<PendingApproval>();
    }
    yield* conversation.append({
      eventId: approval.turnEventId,
      recordedAs: approval.pendingApprovalId,
      rows: [approvalStatusRowOf(approval, expiredStatus)],
    });
    yield* settleExpiredFormCard(approval);
    return Option.some(approval);
  }
);

const recordExpiryMetric = (ownerId: OwnerId, approval: PendingApproval) =>
  recordApprovalAnswerMetric({
    ownerId,
    eventId: approval.turnEventId,
    approval,
    result: "expired",
    path: "expiry",
  });

export const expireDueApprovals = Effect.fnUntraced(
  function* expireDueApprovals(ownerId: OwnerId) {
    const { database } = yield* AgentStorage;
    const now = yield* DateTime.now;
    const due = yield* approvalsDueToExpire(database, now);
    if (due.length === 0) {
      return;
    }
    yield* Effect.forEach(
      oneApprovalOfEachMessage(due),
      editMessageOfApproval,
      { discard: true }
    );
    const expired = yield* database.transaction(() =>
      Effect.forEach(
        due,
        (approval) => expireWithConversationEntry(approval, now),
        { concurrency: 1 }
      )
    );
    yield* Effect.forEach(
      expired.flatMap(Option.toArray),
      (approval) => recordExpiryMetric(ownerId, approval),
      { discard: true }
    );
    yield* Effect.forEach(expired.flatMap(Option.toArray), wakeJobOf, {
      discard: true,
    });
  }
);
