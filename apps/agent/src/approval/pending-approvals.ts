import { and, asc, eq, gt, inArray, notInArray } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";

import type { ChannelName } from "../channels/channel-name.ts";
import type { ApprovalMessage, MessageCopy } from "../channels/channel.ts";
import { Journal } from "../journal/journal.ts";
import { encodeServerAnswer, valueCodeOf } from "../mcp/mcp-server-question.ts";
import type {
  ServerAnswer,
  ServerQuestion,
} from "../mcp/mcp-server-question.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { adoptToolDraftsIn } from "./adopt-tool-drafts.ts";
import type { ToolDraftAdoption } from "./adopt-tool-drafts.ts";
import type {
  ApprovalAnswering,
  ApprovalRunRecord,
} from "./approval-answering.ts";
import { outcomeResultText, runRecordOf } from "./approval-run-record.ts";
import type { AnswerLabels } from "./approval-summary.ts";
import { approvalsOfMessageIn } from "./approvals-of-message.ts";
import { callsOneOf } from "./calls-of-tools.ts";
import { draftApprovalOf } from "./draft-approval-of.ts";
import { insertDraft } from "./draft-insert.ts";
import type {
  CallDraftRequest,
  DraftRequest,
  ProposalDraftRequest,
} from "./draft-insert.ts";
import { draftsOfTurn } from "./drafts-of-turn.ts";
import { joinDraftsIn } from "./join-drafts.ts";
import { proposalWithActionExists } from "./offered-actions.ts";
import type { OfferedAction } from "./offered-actions.ts";
import { newPendingApprovalId } from "./pending-approval-id.ts";
import {
  journalFieldsOf,
  openedRecordFieldsOf,
} from "./pending-approval-journal.ts";
import {
  decodeOpenedApproval,
  CopyMessageIdsSchema,
  decodePendingApproval,
  holdsStoredActions,
} from "./pending-approval.ts";
import type { PendingApproval } from "./pending-approval.ts";
import { pendingApprovals } from "./pending-approvals-schema.ts";
import { withdrawalRefusalOf } from "./proposal-withdrawal.ts";
import type { WithdrawalRequest } from "./proposal-withdrawal.ts";
import type { ProposalOffer } from "./proposal.ts";

const openedColumns = {
  pendingApprovalId: pendingApprovals.pendingApprovalId,
  kind: pendingApprovals.kind,
  toolName: pendingApprovals.toolName,
  serverQuestion: pendingApprovals.serverQuestion,
  proposal: pendingApprovals.proposal,
};

const encodeCopyMessageIds = Schema.encodeSync(
  Schema.fromJsonString(CopyMessageIdsSchema)
);

export { draftApprovalOf };

export interface SentDrafts {
  readonly turnEventId: string;
  readonly channel: ChannelName;
  readonly approvalMessages: readonly ApprovalMessage[];
  readonly copy?: MessageCopy | undefined;
}
export type DraftApproval =
  | {
      readonly pendingApprovalId: string;
      readonly summary: string;
      readonly shortLine?: string | undefined;
      readonly ownerSummary?: string | undefined;
      readonly answerLabels?: AnswerLabels | undefined;
      readonly reviewerReason?: string | undefined;
      readonly serverQuestion?: ServerQuestion | undefined;
      readonly alwaysFor?: string | undefined;
      readonly proposal?: undefined;
      readonly batch?: undefined;
    }
  | {
      readonly pendingApprovalId: string;
      readonly proposal: ProposalOffer;
      readonly reviewerReason?: string | undefined;
      readonly batch?: undefined;
    }
  | {
      readonly pendingApprovalId: string;
      readonly batch: ProposalOffer;
      readonly reviewerReason?: undefined;
      readonly proposal?: undefined;
    };

export interface ApprovalAnswerRequest extends ApprovalAnswering {
  readonly kind: PendingApproval["kind"];
  readonly runsCalls: boolean;
  readonly answeredChannel: ChannelName;
  readonly selectedChoice?: number | undefined;
  readonly lineSelection?: number | undefined;
  readonly selectionSize?: number | undefined;
  readonly serverAnswer?: ServerAnswer | undefined;
}

const makePendingApprovals = Effect.gen(function* makePendingApprovalsEffect() {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;

  const insertNewDraft = Effect.fnUntraced(function* insertNewDraft(
    request: DraftRequest
  ) {
    const pendingApprovalId = newPendingApprovalId();
    yield* insertDraft(database, pendingApprovalId, request);
    return pendingApprovalId;
  });

  const draft = (request: CallDraftRequest) =>
    insertNewDraft(request).pipe(
      Effect.map((pendingApprovalId): DraftApproval => ({
        pendingApprovalId,
        summary: request.summary,
        shortLine: request.shortLine,
        alwaysFor: request.grant?.words,
        ownerSummary: request.ownerSummary,
        answerLabels: request.answerLabels,
        reviewerReason: request.reviewerReason,
        serverQuestion: request.serverQuestion,
      }))
    );

  const draftProposal = (request: ProposalDraftRequest) =>
    insertNewDraft(request).pipe(
      Effect.map((pendingApprovalId): DraftApproval => ({
        pendingApprovalId,
        proposal: request.proposal,
        reviewerReason: request.reviewerReason,
      }))
    );

  const joinDrafts = (turnEventId: string, drafts: readonly DraftApproval[]) =>
    joinDraftsIn({ database, insertNewDraft }, turnEventId, drafts);

  const forTurn = (turnEventId: string) =>
    database
      .select()
      .from(pendingApprovals)
      .where(eq(pendingApprovals.turnEventId, turnEventId))
      .orderBy(asc(pendingApprovals.position))
      .pipe(
        Effect.map((rows) => rows.map((row) => decodePendingApproval(row)))
      );

  const hasProposalWithAction = (action: OfferedAction) =>
    proposalWithActionExists(database, action);

  const journalOpened = Effect.fnUntraced(function* journalOpened(
    turnEventId: string,
    opened: readonly unknown[]
  ) {
    for (const row of opened.map((returned) =>
      decodeOpenedApproval(returned)
    )) {
      yield* journal.append({
        _tag: "ApprovalPending",
        eventId: turnEventId,
        pendingApprovalId: row.pendingApprovalId,
        ...openedRecordFieldsOf(row),
      });
    }
  });

  const openSentDraft = Effect.fnUntraced(function* openSentDraft(
    turnEventId: string,
    { channel, copy }: Pick<SentDrafts, "channel" | "copy">,
    { pendingApprovalId, channelMessageId }: ApprovalMessage
  ) {
    const opened = yield* database
      .update(pendingApprovals)
      .set({
        state: "pending",
        channel,
        channelMessageId,
        copyMessageIds:
          copy === undefined
            ? null
            : encodeCopyMessageIds({ [copy.channel]: copy.channelMessageId }),
      })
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

  const openSentDrafts = ({
    turnEventId,
    channel,
    approvalMessages,
    copy,
  }: SentDrafts) =>
    Effect.forEach(
      approvalMessages,
      (approvalMessage) =>
        openSentDraft(turnEventId, { channel, copy }, approvalMessage),
      { discard: true }
    );

  const openDrafts = (sent: SentDrafts) =>
    database.transaction(() => openSentDrafts(sent));

  const dropDrafts = (
    turnEventId: string,
    keptToolCallIds: readonly string[] = []
  ) =>
    database
      .delete(pendingApprovals)
      .where(
        and(
          draftsOfTurn(turnEventId),
          notInArray(pendingApprovals.toolCallId, [...keptToolCallIds])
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
    kind,
    answer,
    answeredChannel,
    runsCalls,
    selectedChoice,
    lineSelection,
    selectionSize,
    serverAnswer,
  }: ApprovalAnswerRequest) {
    const now = DateTime.formatIso(yield* DateTime.now);
    const answered = yield* database
      .update(pendingApprovals)
      .set({
        state: runsCalls ? "approved" : "rejected",
        answeredChannel,
        selectedChoice: selectedChoice ?? null,
        lineSelection: lineSelection ?? null,
        serverAnswer:
          serverAnswer === undefined ? null : encodeServerAnswer(serverAnswer),
      })
      .where(
        and(
          eq(pendingApprovals.pendingApprovalId, pendingApprovalId),
          eq(pendingApprovals.kind, kind),
          eq(pendingApprovals.state, "pending"),
          gt(pendingApprovals.expiresAt, now)
        )
      )
      .returning(openedColumns);
    const [row] = answered.map((returned) => decodeOpenedApproval(returned));
    if (row === undefined) {
      return false;
    }
    yield* journal.append({
      _tag: "ApprovalAnswered",
      eventId,
      pendingApprovalId,
      answer,
      ...(selectedChoice === undefined ? {} : { choice: selectedChoice }),
      ...(selectionSize === undefined ? {} : { selectionSize }),
      ...(holdsStoredActions(row) ||
      row.serverQuestion === null ||
      serverAnswer === undefined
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

  const withdraw = ({ eventId, pendingApprovalId }: WithdrawalRequest) =>
    database.transaction(() =>
      Effect.gen(function* withdrawEffect() {
        const refusal = withdrawalRefusalOf(
          yield* byId(pendingApprovalId),
          yield* DateTime.now
        );
        if (refusal !== undefined) {
          return Option.some(refusal);
        }
        yield* database
          .update(pendingApprovals)
          .set({ state: "withdrawn" })
          .where(
            and(
              eq(pendingApprovals.pendingApprovalId, pendingApprovalId),
              eq(pendingApprovals.state, "pending")
            )
          );
        yield* journal.append({
          _tag: "ApprovalWithdrawn",
          eventId,
          pendingApprovalId,
        });
        return Option.none();
      })
    );

  const withdrawOpenOfTurns = (
    eventId: string,
    turnEventIds: readonly string[],
    toolNames?: readonly string[]
  ) =>
    turnEventIds.length === 0
      ? Effect.succeed<readonly string[]>([])
      : database.transaction(() =>
          Effect.gen(function* withdrawOpenOfTurnsEffect() {
            const ofTurns = and(
              inArray(pendingApprovals.turnEventId, [...turnEventIds]),
              toolNames === undefined ? undefined : callsOneOf(toolNames)
            );
            yield* database
              .delete(pendingApprovals)
              .where(and(ofTurns, eq(pendingApprovals.state, "draft")));
            const withdrawn = yield* database
              .update(pendingApprovals)
              .set({ state: "withdrawn" })
              .where(and(ofTurns, eq(pendingApprovals.state, "pending")))
              .returning({
                pendingApprovalId: pendingApprovals.pendingApprovalId,
              });
            for (const { pendingApprovalId } of withdrawn) {
              yield* journal.append({
                _tag: "ApprovalWithdrawn",
                eventId,
                pendingApprovalId,
              });
            }
            return withdrawn.map(({ pendingApprovalId }) => pendingApprovalId);
          })
        );

  const adoptToolDrafts = (adoption: Omit<ToolDraftAdoption, "database">) =>
    adoptToolDraftsIn({ database, ...adoption });

  const settleApproved = ({ pendingApprovalId, outcome }: ApprovalRunRecord) =>
    database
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

  const recordRun = Effect.fnUntraced(function* recordRun(
    run: ApprovalRunRecord
  ) {
    yield* settleApproved(run);
    yield* journal.append(runRecordOf(run));
  });

  return {
    draft,
    draftProposal,
    joinDrafts,
    settleApproved,
    forTurn,
    ofMessage: approvalsOfMessageIn(database),
    hasProposalWithAction,
    openDrafts,
    dropDrafts,
    openUnconfirmedDrafts,
    byId,
    answerPending,
    withdraw,
    withdrawOpenOfTurns,
    adoptToolDrafts,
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
