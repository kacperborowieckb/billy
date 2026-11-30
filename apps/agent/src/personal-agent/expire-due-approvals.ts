import { DateTime, Effect } from "effect";

import {
  approvalsDueToExpire,
  expireApproval,
} from "../approval/approval-expiry.ts";
import { expiredStatus } from "../approval/approval-status.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import { AgentStorage } from "./agent-storage.ts";
import { editMessageOfApproval } from "./approval-message-edit.ts";
import { approvalStatusRowOf } from "./approval-status-row.ts";
import { Conversation } from "./conversation.ts";

const oneApprovalOfEachMessage = (due: readonly PendingApproval[]) => [
  ...new Map(
    due.flatMap((approval) =>
      approval.channelMessageId === null
        ? []
        : [[approval.channelMessageId, approval] as const]
    )
  ).values(),
];

const expireWithConversationEntry = Effect.fnUntraced(
  function* expireWithConversationEntry(
    approval: PendingApproval,
    now: DateTime.Utc
  ) {
    const { database } = yield* AgentStorage;
    const conversation = yield* Conversation;
    if (yield* expireApproval(database, approval, now)) {
      yield* conversation.append({
        eventId: approval.turnEventId,
        recordedAs: approval.pendingApprovalId,
        rows: [approvalStatusRowOf(approval, expiredStatus)],
      });
    }
  }
);

export const expireDueApprovals = Effect.gen(
  function* expireDueApprovalsEffect() {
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
    yield* database.transaction(() =>
      Effect.forEach(
        due,
        (approval) => expireWithConversationEntry(approval, now),
        { discard: true }
      )
    );
  }
);
