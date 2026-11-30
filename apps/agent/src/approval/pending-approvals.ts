import { and, asc, eq, gt, inArray, ne, notInArray } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";

import type { ApprovalMessage } from "../channels/channel.ts";
import { Journal } from "../journal/journal.ts";
import {
  encodeServerAnswer,
  ServerAnswerSchema,
  ServerQuestionSchema,
  valueCodeOf,
} from "../mcp/mcp-server-question.ts";
import type {
  ServerAnswer,
  ServerQuestion,
} from "../mcp/mcp-server-question.ts";
import type { TrustLevel } from "../notes/note.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  pendingApprovalKinds,
  pendingApprovalStates,
  trustLevels,
} from "../personal-agent/storage-values.ts";
import type {
  ApprovalAnswering,
  ApprovalRunRecord,
} from "./approval-answering.ts";
import { ApprovalOriginSchema } from "./approval-origin.ts";
import { encodeFrozenInput, insertDraft } from "./draft-insert.ts";
import type { DraftRequest } from "./draft-insert.ts";
import { newPendingApprovalId } from "./pending-approval-id.ts";
import { pendingApprovals } from "./pending-approvals-schema.ts";

export const PendingApprovalSchema = Schema.Struct({
  pendingApprovalId: Schema.String,
  kind: Schema.Literals(pendingApprovalKinds),
  serverQuestion: Schema.NullOr(Schema.fromJsonString(ServerQuestionSchema)),
  serverAnswer: Schema.NullOr(Schema.fromJsonString(ServerAnswerSchema)),
  turnEventId: Schema.String,
  toolCallId: Schema.String,
  toolName: Schema.String,
  frozenInput: Schema.fromJsonString(Schema.Unknown),
  summary: Schema.String,
  ownerSummary: Schema.NullOr(Schema.String),
  trustLevel: Schema.Literals(trustLevels),
  state: Schema.Literals(pendingApprovalStates),
  createdAt: Schema.String,
  expiresAt: Schema.String,
  channelMessageId: Schema.NullOr(Schema.String),
  result: Schema.NullOr(Schema.String),
  reviewerReason: Schema.NullOr(Schema.String),
  expectedFingerprint: Schema.NullOr(Schema.String),
  origin: Schema.fromJsonString(ApprovalOriginSchema),
});

export type PendingApproval = typeof PendingApprovalSchema.Type;

export const decodePendingApproval = Schema.decodeUnknownSync(
  PendingApprovalSchema
);

const decodeOpened = Schema.decodeUnknownSync(
  PendingApprovalSchema.mapFields((fields) => ({
    pendingApprovalId: fields.pendingApprovalId,
    toolName: fields.toolName,
    serverQuestion: fields.serverQuestion,
  }))
);

const openedColumns = {
  pendingApprovalId: pendingApprovals.pendingApprovalId,
  toolName: pendingApprovals.toolName,
  serverQuestion: pendingApprovals.serverQuestion,
};

const journalFieldsOf = ({
  catalogId,
  tool,
  form,
}: Pick<ServerQuestion, "catalogId" | "tool" | "form">) => ({
  catalogId,
  tool,
  field: form.field,
});

export interface SentDrafts {
  readonly turnEventId: string;
  readonly approvalMessages: readonly ApprovalMessage[];
}

export interface DraftApproval {
  readonly pendingApprovalId: string;
  readonly summary: string;
  readonly ownerSummary?: string | undefined;
  readonly reviewerReason?: string | undefined;
  readonly serverQuestion?: ServerQuestion | undefined;
}

export interface ApprovalAnswerRequest extends ApprovalAnswering {
  readonly serverAnswer?: ServerAnswer | undefined;
}

const draftApprovalOf = (row: PendingApproval): DraftApproval => ({
  pendingApprovalId: row.pendingApprovalId,
  summary: row.summary,
  ...(row.ownerSummary === null ? {} : { ownerSummary: row.ownerSummary }),
  ...(row.reviewerReason === null
    ? {}
    : { reviewerReason: row.reviewerReason }),
  ...(row.serverQuestion === null
    ? {}
    : { serverQuestion: row.serverQuestion }),
});

const draftsOfTurn = (turnEventId: string) =>
  and(
    eq(pendingApprovals.turnEventId, turnEventId),
    eq(pendingApprovals.state, "draft")
  );

const outcomeResultText = (outcome: ApprovalRunRecord["outcome"]) => {
  switch (outcome.result) {
    case "executed": {
      return encodeFrozenInput(outcome.output ?? null);
    }
    case "failed": {
      return outcome.reason;
    }
    default: {
      return null;
    }
  }
};

const makePendingApprovals = Effect.gen(function* makePendingApprovalsEffect() {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;

  const draft = Effect.fnUntraced(function* draft(request: DraftRequest) {
    const pendingApprovalId = newPendingApprovalId();
    yield* insertDraft(database, pendingApprovalId, request);
    return {
      pendingApprovalId,
      summary: request.summary,
      ownerSummary: request.ownerSummary,
      reviewerReason: request.reviewerReason,
      serverQuestion: request.serverQuestion,
    } satisfies DraftApproval;
  });

  const forTurn = (turnEventId: string) =>
    database
      .select()
      .from(pendingApprovals)
      .where(eq(pendingApprovals.turnEventId, turnEventId))
      .orderBy(asc(pendingApprovals.position))
      .pipe(
        Effect.map((rows) => rows.map((row) => decodePendingApproval(row)))
      );

  const journalOpened = Effect.fnUntraced(function* journalOpened(
    turnEventId: string,
    opened: readonly unknown[]
  ) {
    for (const row of opened.map((returned) => decodeOpened(returned))) {
      yield* journal.append({
        _tag: "ApprovalPending",
        eventId: turnEventId,
        pendingApprovalId: row.pendingApprovalId,
        toolName: row.toolName,
        ...(row.serverQuestion === null
          ? {}
          : { serverQuestion: journalFieldsOf(row.serverQuestion) }),
      });
    }
  });

  const openSentDraft = Effect.fnUntraced(function* openSentDraft(
    turnEventId: string,
    { pendingApprovalId, channelMessageId }: ApprovalMessage
  ) {
    const opened = yield* database
      .update(pendingApprovals)
      .set({ state: "pending", channelMessageId })
      .where(
        and(
          eq(pendingApprovals.turnEventId, turnEventId),
          eq(pendingApprovals.state, "draft"),
          eq(pendingApprovals.pendingApprovalId, pendingApprovalId)
        )
      )
      .returning(openedColumns);
    yield* journalOpened(turnEventId, opened);
  });

  const openSentDrafts = ({ turnEventId, approvalMessages }: SentDrafts) =>
    Effect.forEach(
      approvalMessages,
      (approvalMessage) => openSentDraft(turnEventId, approvalMessage),
      { discard: true }
    );

  const openDrafts = (sent: SentDrafts) =>
    database.transaction(() => openSentDrafts(sent));

  const dropDrafts = (turnEventId: string, keptToolCallId?: string) =>
    database
      .delete(pendingApprovals)
      .where(
        keptToolCallId === undefined
          ? draftsOfTurn(turnEventId)
          : and(
              draftsOfTurn(turnEventId),
              ne(pendingApprovals.toolCallId, keptToolCallId)
            )
      )
      .pipe(Effect.asVoid);

  const openUnconfirmedDrafts = (turnEventId: string) =>
    database.transaction(() =>
      Effect.gen(function* openUnconfirmedDraftsEffect() {
        const opened = yield* database
          .update(pendingApprovals)
          .set({ state: "pending" })
          .where(draftsOfTurn(turnEventId))
          .returning(openedColumns);
        yield* journalOpened(turnEventId, opened);
      })
    );

  const byId = (pendingApprovalId: string) =>
    database
      .select()
      .from(pendingApprovals)
      .where(eq(pendingApprovals.pendingApprovalId, pendingApprovalId))
      .pipe(
        Effect.map((rows) =>
          Option.fromNullishOr(rows.at(0)).pipe(
            Option.map((row) => decodePendingApproval(row))
          )
        )
      );

  const answerPending = Effect.fnUntraced(function* answerPending({
    eventId,
    pendingApprovalId,
    answer,
    serverAnswer,
  }: ApprovalAnswerRequest) {
    const now = DateTime.formatIso(yield* DateTime.now);
    const answered = yield* database
      .update(pendingApprovals)
      .set({
        state: answer === "reject" ? "rejected" : "approved",
        serverAnswer:
          serverAnswer === undefined ? null : encodeServerAnswer(serverAnswer),
      })
      .where(
        and(
          eq(pendingApprovals.pendingApprovalId, pendingApprovalId),
          eq(
            pendingApprovals.kind,
            serverAnswer === undefined ? "approval" : "server_question"
          ),
          eq(pendingApprovals.state, "pending"),
          gt(pendingApprovals.expiresAt, now)
        )
      )
      .returning(openedColumns);
    const [row] = answered.map((returned) => decodeOpened(returned));
    if (row === undefined) {
      return false;
    }
    yield* journal.append({
      _tag: "ApprovalAnswered",
      eventId,
      pendingApprovalId,
      answer,
      ...(row.serverQuestion === null || serverAnswer === undefined
        ? {}
        : {
            serverQuestion: {
              ...journalFieldsOf(row.serverQuestion),
              value: valueCodeOf(serverAnswer),
            },
          }),
    });
    return true;
  });

  const answeredIdsAmong = (toolCallIds: readonly string[]) =>
    database
      .select({ pendingApprovalId: pendingApprovals.pendingApprovalId })
      .from(pendingApprovals)
      .where(inArray(pendingApprovals.pendingApprovalId, [...toolCallIds]))
      .pipe(
        Effect.map(
          (rows) =>
            new Set(rows.map(({ pendingApprovalId }) => pendingApprovalId))
        )
      );

  const adoptServerQuestions = Effect.fnUntraced(function* adoptServerQuestions(
    turnEventId: string,
    trustLevel: TrustLevel,
    adoptedIds: readonly string[]
  ) {
    const rows = yield* database
      .select()
      .from(pendingApprovals)
      .where(
        and(
          draftsOfTurn(turnEventId),
          eq(pendingApprovals.kind, "server_question"),
          notInArray(pendingApprovals.pendingApprovalId, [...adoptedIds])
        )
      )
      .orderBy(asc(pendingApprovals.position));
    const questions = rows.map((row) => decodePendingApproval(row));
    const madeByAnsweredRun = yield* answeredIdsAmong(
      questions.map(({ toolCallId }) => toolCallId)
    );
    const madeInThisTurn = questions
      .filter(({ toolCallId }) => !madeByAnsweredRun.has(toolCallId))
      .map(({ pendingApprovalId }) => pendingApprovalId);
    yield* database
      .update(pendingApprovals)
      .set({ trustLevel })
      .where(inArray(pendingApprovals.pendingApprovalId, madeInThisTurn));
    return questions.map((question) =>
      draftApprovalOf(
        madeByAnsweredRun.has(question.toolCallId)
          ? question
          : { ...question, trustLevel }
      )
    );
  });

  const recordRun = Effect.fnUntraced(function* recordRun({
    eventId,
    pendingApprovalId,
    outcome,
  }: ApprovalRunRecord) {
    yield* database
      .update(pendingApprovals)
      .set({
        state: outcome.result,
        result: outcomeResultText(outcome),
      })
      .where(
        and(
          eq(pendingApprovals.pendingApprovalId, pendingApprovalId),
          eq(pendingApprovals.state, "approved")
        )
      );
    yield* journal.append({
      _tag: "ApprovalRun",
      eventId,
      pendingApprovalId,
      result: outcome.result,
      ...(outcome.result === "failed" ? { reason: outcome.reason } : {}),
    });
  });

  return {
    draft,
    forTurn,
    openDrafts,
    dropDrafts,
    openUnconfirmedDrafts,
    byId,
    answerPending,
    adoptServerQuestions,
    recordRun,
  };
});

export class PendingApprovals extends Context.Service<
  PendingApprovals,
  Effect.Success<typeof makePendingApprovals>
>()("PendingApprovals") {
  static readonly layer = Layer.effect(PendingApprovals, makePendingApprovals);
}

export const dropDraftsOf = (turnEventId: string) =>
  PendingApprovals.pipe(
    Effect.flatMap((store) => store.dropDrafts(turnEventId))
  );
