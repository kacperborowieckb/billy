import { and, asc, eq, gt, inArray, lte, min } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { Period } from "../time/period.ts";
import { decodePendingApproval, isProposal } from "./pending-approval.ts";
import type { PendingApproval } from "./pending-approval.ts";
import { pendingApprovals } from "./pending-approvals-schema.ts";

type Database = AgentStorage["Service"]["database"];

const pendingBy = (now: DateTime.Utc) =>
  and(
    eq(pendingApprovals.state, "pending"),
    lte(pendingApprovals.expiresAt, DateTime.formatIso(now))
  );

export const earliestApprovalExpiryAt = (database: Database) =>
  database
    .select({ expiresAt: min(pendingApprovals.expiresAt) })
    .from(pendingApprovals)
    .where(eq(pendingApprovals.state, "pending"))
    .pipe(
      Effect.map(([row]) =>
        Option.fromNullishOr(row?.expiresAt).pipe(
          Option.map((expiresAt) => DateTime.makeUnsafe(expiresAt))
        )
      )
    );

export const approvalsDueToExpire = (database: Database, now: DateTime.Utc) =>
  database
    .select()
    .from(pendingApprovals)
    .where(pendingBy(now))
    .orderBy(asc(pendingApprovals.position))
    .pipe(Effect.map((rows) => rows.map((row) => decodePendingApproval(row))));

export const unansweredGateApprovalsExpiredIn = (
  database: Database,
  { after, upTo }: Period
) =>
  database
    .select()
    .from(pendingApprovals)
    .where(
      and(
        inArray(pendingApprovals.kind, ["approval", "batch"]),
        inArray(pendingApprovals.state, ["pending", "expired"]),
        lte(pendingApprovals.expiresAt, DateTime.formatIso(upTo)),
        after.pipe(
          Option.map((instant) =>
            gt(pendingApprovals.expiresAt, DateTime.formatIso(instant))
          ),
          Option.getOrUndefined
        )
      )
    )
    .orderBy(asc(pendingApprovals.position))
    .pipe(
      Effect.map((rows) =>
        rows
          .map((row) => decodePendingApproval(row))
          .filter((approval) => !isProposal(approval))
      )
    );

export const expireApproval = Effect.fnUntraced(function* expireApproval(
  database: Database,
  approval: PendingApproval,
  now: DateTime.Utc
) {
  const journal = yield* Journal;
  const expired = yield* database
    .update(pendingApprovals)
    .set({ state: "expired" })
    .where(
      and(
        eq(pendingApprovals.pendingApprovalId, approval.pendingApprovalId),
        pendingBy(now)
      )
    )
    .returning({ pendingApprovalId: pendingApprovals.pendingApprovalId });
  if (expired.length === 0) {
    return false;
  }
  yield* journal.append({
    _tag: "ApprovalExpired",
    eventId: approval.turnEventId,
    pendingApprovalId: approval.pendingApprovalId,
  });
  return true;
});
