import { Effect, Option } from "effect";

import { PendingApprovals } from "../approval/pending-approvals.ts";
import { Journal } from "../journal/journal.ts";
import { editMessageOfApproval } from "./approval-message-edit.ts";

export const proposalsWithdrawnBy = Effect.fnUntraced(
  function* proposalsWithdrawnBy(eventId: string) {
    const journal = yield* Journal;
    const pendingApprovals = yield* PendingApprovals;
    const found = yield* Effect.forEach(
      (yield* journal.readForEvent(eventId)).flatMap(({ record }) =>
        record._tag === "ApprovalWithdrawn" ? [record.pendingApprovalId] : []
      ),
      (pendingApprovalId) => pendingApprovals.byId(pendingApprovalId)
    );
    return found.flatMap(Option.toArray);
  }
);

export const showProposalsWithdrawnBy = (eventId: string) =>
  proposalsWithdrawnBy(eventId).pipe(
    Effect.flatMap((withdrawn) =>
      Effect.forEach(withdrawn, editMessageOfApproval, { discard: true })
    )
  );
