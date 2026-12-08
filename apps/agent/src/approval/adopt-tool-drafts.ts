import { asc, and, inArray, notInArray } from "drizzle-orm";
import { Effect } from "effect";

import type { TrustLevel } from "../notes/note.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { draftApprovalOf } from "./draft-approval-of.ts";
import { draftsOfTurn } from "./drafts-of-turn.ts";
import {
  decodePendingApproval,
  holdsStoredActions,
} from "./pending-approval.ts";
import type { CallApproval } from "./pending-approval.ts";
import { pendingApprovals } from "./pending-approvals-schema.ts";
import { pendingApprovalIdOfCallId } from "./proposal.ts";

type Database = AgentStorage["Service"]["database"];

export interface ToolDraftAdoption {
  readonly database: Database;
  readonly turnEventId: string;
  readonly trustLevel: TrustLevel;
  readonly adoptedIds: readonly string[];
}

const answeredIdsAmong = (database: Database, toolCallIds: readonly string[]) =>
  database
    .select({ pendingApprovalId: pendingApprovals.pendingApprovalId })
    .from(pendingApprovals)
    .where(
      inArray(
        pendingApprovals.pendingApprovalId,
        toolCallIds.map(pendingApprovalIdOfCallId)
      )
    )
    .pipe(
      Effect.map(
        (rows) =>
          new Set(rows.map(({ pendingApprovalId }) => pendingApprovalId))
      )
    );

export const adoptToolDraftsIn = Effect.fnUntraced(function* adoptToolDraftsIn({
  database,
  turnEventId,
  trustLevel,
  adoptedIds,
}: ToolDraftAdoption) {
  const rows = yield* database
    .select()
    .from(pendingApprovals)
    .where(
      and(
        draftsOfTurn(turnEventId),
        inArray(pendingApprovals.kind, ["server_question", "forget_plan"]),
        notInArray(pendingApprovals.pendingApprovalId, [...adoptedIds])
      )
    )
    .orderBy(asc(pendingApprovals.position));
  const questions = rows
    .map((row) => decodePendingApproval(row))
    .filter((approval) => !holdsStoredActions(approval));
  const madeByAnsweredRun = yield* answeredIdsAmong(
    database,
    questions.map(({ toolCallId }) => toolCallId)
  );
  const isMadeByAnsweredRun = ({ toolCallId }: CallApproval) =>
    madeByAnsweredRun.has(pendingApprovalIdOfCallId(toolCallId));
  const madeInThisTurn = questions
    .filter((question) => !isMadeByAnsweredRun(question))
    .map(({ pendingApprovalId }) => pendingApprovalId);
  yield* database
    .update(pendingApprovals)
    .set({ trustLevel })
    .where(inArray(pendingApprovals.pendingApprovalId, madeInThisTurn));
  return questions.map((question) =>
    draftApprovalOf(
      isMadeByAnsweredRun(question) ? question : { ...question, trustLevel }
    )
  );
});
