import { asc, eq, inArray, and } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  batchChunksOf,
  batchDraftRequestOf,
  isJoinableDraft,
} from "./batch-draft.ts";
import { orderedByConnection } from "./connection-lines.ts";
import type { DraftRequest } from "./draft-insert.ts";
import {
  decodePendingApproval,
  holdsStoredActions,
} from "./pending-approval.ts";
import type { CallApproval } from "./pending-approval.ts";
import { pendingApprovals } from "./pending-approvals-schema.ts";
import type { DraftApproval } from "./pending-approvals.ts";

type Database = AgentStorage["Service"]["database"];

type InsertDraft = (request: DraftRequest) => Effect.Effect<string, unknown>;

const joinableDraftsOf = (
  rows: readonly (typeof pendingApprovals.$inferSelect)[],
  draftIds: ReadonlySet<string>
) =>
  rows
    .map((row) => decodePendingApproval(row))
    .filter(
      (row): row is CallApproval =>
        !holdsStoredActions(row) &&
        draftIds.has(row.pendingApprovalId) &&
        isJoinableDraft(row)
    );

interface JoiningStore {
  readonly database: Database;
  readonly insertNewDraft: InsertDraft;
}

export const joinDraftsIn = (
  { database, insertNewDraft }: JoiningStore,
  turnEventId: string,
  drafts: readonly DraftApproval[]
) => {
  const draftIds = new Set(
    drafts.map(({ pendingApprovalId }) => pendingApprovalId)
  );
  return database.transaction(() =>
    Effect.gen(function* joinDraftsEffect() {
      const rows = yield* database
        .select()
        .from(pendingApprovals)
        .where(
          and(
            eq(pendingApprovals.turnEventId, turnEventId),
            eq(pendingApprovals.state, "draft")
          )
        )
        .orderBy(asc(pendingApprovals.position));
      const batchAt = new Map<string, DraftApproval>();
      const joined = new Set<string>();
      for (const [first, ...rest] of batchChunksOf(
        orderedByConnection(joinableDraftsOf(rows, draftIds))
      )) {
        if (first === undefined || rest.length === 0) {
          continue;
        }
        const request = batchDraftRequestOf([first, ...rest]);
        const pendingApprovalId = yield* insertNewDraft(request);
        if ([first, ...rest].some(({ fromFileText }) => fromFileText)) {
          yield* database
            .update(pendingApprovals)
            .set({ fromFileText: true })
            .where(eq(pendingApprovals.pendingApprovalId, pendingApprovalId));
        }
        const memberIds = [first, ...rest].map(
          (member) => member.pendingApprovalId
        );
        yield* database
          .delete(pendingApprovals)
          .where(inArray(pendingApprovals.pendingApprovalId, memberIds));
        batchAt.set(first.pendingApprovalId, {
          pendingApprovalId,
          batch: request.batch,
        });
        for (const id of memberIds) {
          joined.add(id);
        }
      }
      return drafts.flatMap((existing) => {
        const batch = batchAt.get(existing.pendingApprovalId);
        if (batch !== undefined) {
          return [batch];
        }
        return joined.has(existing.pendingApprovalId) ? [] : [existing];
      });
    })
  );
};
