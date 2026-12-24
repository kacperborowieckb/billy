import { eq, max } from "drizzle-orm";
import { DateTime, Effect, Schema } from "effect";

import { encodeServerQuestion } from "../mcp/mcp-server-question.ts";
import type { ServerQuestion } from "../mcp/mcp-server-question.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import { recordIdsReadIn } from "../work-log/records-read.ts";
import {
  encodeApprovalOrigin,
  ownerMessageBurstOrigin,
} from "./approval-origin.ts";
import type { ApprovalOrigin } from "./approval-origin.ts";
import { reminderInstantOf } from "./approval-reminder.ts";
import { encodeAnswerLabels } from "./approval-summary.ts";
import type { AnswerLabels } from "./approval-summary.ts";
import type { CallClass } from "./call-class.ts";
import { isCheckInCard } from "./check-in-card.ts";
import { encodeGrantBounds } from "./grant-bound.ts";
import type { GrantOffer } from "./grant.ts";
import { pendingApprovals } from "./pending-approvals-schema.ts";
import { encodeProposalOffer } from "./proposal.ts";
import type { ProposalOffer } from "./proposal.ts";

type Database = AgentStorage["Service"]["database"];

export const encodeFrozenInput = Schema.encodeSync(
  Schema.fromJsonString(Schema.Unknown)
);

interface SharedDraftRequest {
  readonly turnEventId: string;
  readonly toolCallId: string;
  readonly reviewerReason?: string | undefined;
  readonly trustLevel: TrustLevel;
  readonly expiresAt: DateTime.Utc;
  readonly origin?: ApprovalOrigin | undefined;
}

export interface CallDraftRequest extends SharedDraftRequest {
  readonly toolName: string;
  readonly frozenInput: unknown;
  readonly summary: string;
  readonly callClass: CallClass;
  readonly shortLine?: string | undefined;
  readonly ownerSummary?: string | undefined;
  readonly ownerDetails?: string | undefined;
  readonly answerLabels?: AnswerLabels | undefined;
  readonly expectedFingerprint?: string | undefined;
  readonly targetFingerprint?: string | undefined;
  readonly serverQuestion?: ServerQuestion | undefined;
  readonly forgetPlan?: true | undefined;
  readonly grant?: GrantOffer | undefined;
}

export interface ProposalDraftRequest extends SharedDraftRequest {
  readonly proposal: ProposalOffer;
}

export interface BatchDraftRequest extends SharedDraftRequest {
  readonly batch: ProposalOffer;
}

export type DraftRequest =
  | CallDraftRequest
  | ProposalDraftRequest
  | BatchDraftRequest;

const nextPosition = (database: Database) =>
  database
    .select({ last: max(pendingApprovals.position) })
    .from(pendingApprovals)
    .pipe(Effect.map(([row]) => (row?.last ?? 0) + 1));

const originOfDraftIn = (database: Database, turnEventId: string) =>
  database
    .select({ origin: pendingApprovals.origin })
    .from(inboxEvents)
    .innerJoin(
      pendingApprovals,
      eq(pendingApprovals.pendingApprovalId, inboxEvents.pendingApprovalId)
    )
    .where(eq(inboxEvents.eventId, turnEventId))
    .pipe(
      Effect.map(
        ([answered]) =>
          answered?.origin ?? encodeApprovalOrigin(ownerMessageBurstOrigin)
      )
    );

const callKindOf = ({ serverQuestion, forgetPlan }: CallDraftRequest) => {
  if (forgetPlan === true) {
    return "forget_plan";
  }
  return serverQuestion === undefined ? "approval" : "server_question";
};

const kindColumnsOf = (request: DraftRequest) => {
  if ("batch" in request) {
    return {
      kind: "batch",
      proposal: encodeProposalOffer(request.batch),
    } as const;
  }
  if ("proposal" in request) {
    return {
      kind: "choice_proposal",
      proposal: encodeProposalOffer(request.proposal),
    } as const;
  }
  const { serverQuestion } = request;
  return {
    kind: callKindOf(request),
    serverQuestion:
      serverQuestion === undefined
        ? null
        : encodeServerQuestion(serverQuestion),
    toolName: request.toolName,
    frozenInput: encodeFrozenInput(request.frozenInput),
    summary: request.summary,
    shortLine: request.shortLine ?? null,
    ownerSummary: request.ownerSummary ?? null,
    ownerDetails: request.ownerDetails ?? null,
    answerLabels:
      request.answerLabels === undefined
        ? null
        : encodeAnswerLabels(request.answerLabels),
    expectedFingerprint: request.expectedFingerprint ?? null,
    targetFingerprint: request.targetFingerprint ?? null,
    callClass: request.callClass,
    grantKind: request.grant?.kind ?? null,
    grantTarget: request.grant?.words ?? null,
    grantBounds:
      request.grant === undefined
        ? null
        : encodeGrantBounds(request.grant.bounds),
  } as const;
};

export const insertDraft = (
  database: Database,
  pendingApprovalId: string,
  request: DraftRequest
) =>
  database.transaction(() =>
    Effect.gen(function* insertDraftEffect() {
      const createdAt = yield* DateTime.now;
      yield* database.insert(pendingApprovals).values({
        pendingApprovalId,
        ...kindColumnsOf(request),
        position: yield* nextPosition(database),
        origin:
          request.origin === undefined
            ? yield* originOfDraftIn(database, request.turnEventId)
            : encodeApprovalOrigin(request.origin),
        turnEventId: request.turnEventId,
        toolCallId: request.toolCallId,
        recordIds: yield* recordIdsReadIn(database, request.turnEventId),
        reviewerReason: request.reviewerReason ?? null,
        trustLevel: request.trustLevel,
        state: "draft",
        createdAt: DateTime.formatIso(createdAt),
        expiresAt: DateTime.formatIso(request.expiresAt),
        remindAt: isCheckInCard(request)
          ? null
          : DateTime.formatIso(reminderInstantOf(createdAt, request.expiresAt)),
      });
    })
  );
