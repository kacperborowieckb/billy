import { max } from "drizzle-orm";
import { DateTime, Effect, Schema } from "effect";

import { encodeServerQuestion } from "../mcp/mcp-server-question.ts";
import type { ServerQuestion } from "../mcp/mcp-server-question.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { pendingApprovals } from "./pending-approvals-schema.ts";

type Database = AgentStorage["Service"]["database"];

export const encodeFrozenInput = Schema.encodeSync(
  Schema.fromJsonString(Schema.Unknown)
);

export interface DraftRequest {
  readonly turnEventId: string;
  readonly toolCallId: string;
  readonly toolName: string;
  readonly frozenInput: unknown;
  readonly summary: string;
  readonly ownerSummary?: string | undefined;
  readonly reviewerReason?: string | undefined;
  readonly expectedFingerprint?: string | undefined;
  readonly trustLevel: TrustLevel;
  readonly expiresAt: DateTime.Utc;
  readonly serverQuestion?: ServerQuestion | undefined;
}

const nextPosition = (database: Database) =>
  database
    .select({ last: max(pendingApprovals.position) })
    .from(pendingApprovals)
    .pipe(Effect.map(([row]) => (row?.last ?? 0) + 1));

export const insertDraft = (
  database: Database,
  pendingApprovalId: string,
  request: DraftRequest
) =>
  database.transaction(() =>
    Effect.gen(function* insertDraftEffect() {
      yield* database.insert(pendingApprovals).values({
        pendingApprovalId,
        kind:
          request.serverQuestion === undefined ? "approval" : "server_question",
        serverQuestion:
          request.serverQuestion === undefined
            ? null
            : encodeServerQuestion(request.serverQuestion),
        position: yield* nextPosition(database),
        turnEventId: request.turnEventId,
        toolCallId: request.toolCallId,
        toolName: request.toolName,
        frozenInput: encodeFrozenInput(request.frozenInput),
        summary: request.summary,
        ownerSummary: request.ownerSummary ?? null,
        reviewerReason: request.reviewerReason ?? null,
        expectedFingerprint: request.expectedFingerprint ?? null,
        trustLevel: request.trustLevel,
        state: "draft",
        createdAt: DateTime.formatIso(yield* DateTime.now),
        expiresAt: DateTime.formatIso(request.expiresAt),
      });
    })
  );
