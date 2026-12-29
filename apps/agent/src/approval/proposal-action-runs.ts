import { and, eq } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { ApprovalRunRecord } from "./approval-answering.ts";
import { runRecordOf, outcomeResultText } from "./approval-run-record.ts";
import {
  hasEndedRun,
  holdsStoredActions,
  runsAction,
  selectedChoiceOf,
} from "./pending-approval.ts";
import type { PendingApproval } from "./pending-approval.ts";
import { proposalActionRuns } from "./pending-approvals-schema.ts";
import type { ProposalRun } from "./proposal.ts";

export interface ActionRunRecord extends ApprovalRunRecord {
  readonly actionIndex: number;
}

const makeProposalActionRuns = Effect.gen(
  function* makeProposalActionRunsEffect() {
    const { database } = yield* AgentStorage;
    const journal = yield* Journal;

    const start = Effect.fnUntraced(function* start(
      pendingApprovalId: string,
      actionIndex: number
    ) {
      yield* database.insert(proposalActionRuns).values({
        pendingApprovalId,
        actionIndex,
        state: "started",
        startedAt: DateTime.formatIso(yield* DateTime.now),
      });
    });

    const startedIndexOf = (pendingApprovalId: string) =>
      database
        .select({ actionIndex: proposalActionRuns.actionIndex })
        .from(proposalActionRuns)
        .where(
          and(
            eq(proposalActionRuns.pendingApprovalId, pendingApprovalId),
            eq(proposalActionRuns.state, "started")
          )
        )
        .pipe(
          Effect.map(([row]) =>
            Option.fromNullishOr(row).pipe(
              Option.map(({ actionIndex }) => actionIndex)
            )
          )
        );

    const settle = Effect.fnUntraced(function* settle({
      eventId,
      pendingApprovalId,
      actionIndex,
      outcome,
    }: ActionRunRecord) {
      yield* database
        .update(proposalActionRuns)
        .set({ state: outcome.result, result: outcomeResultText(outcome) })
        .where(
          and(
            eq(proposalActionRuns.pendingApprovalId, pendingApprovalId),
            eq(proposalActionRuns.actionIndex, actionIndex),
            eq(proposalActionRuns.state, "started")
          )
        );
      yield* journal.append(
        runRecordOf({ eventId, pendingApprovalId, outcome }, actionIndex)
      );
    });

    const settleUnstarted = Effect.fnUntraced(function* settleUnstarted({
      eventId,
      pendingApprovalId,
      actionIndex,
      outcome,
    }: ActionRunRecord) {
      yield* database.insert(proposalActionRuns).values({
        pendingApprovalId,
        actionIndex,
        state: outcome.result,
        result: outcomeResultText(outcome),
        startedAt: DateTime.formatIso(yield* DateTime.now),
      });
      yield* journal.append(
        runRecordOf({ eventId, pendingApprovalId, outcome }, actionIndex)
      );
    });

    const endedRunOf = Effect.fnUntraced(function* endedRunOf(
      approval: PendingApproval
    ) {
      if (!holdsStoredActions(approval) || !hasEndedRun(approval)) {
        return;
      }
      const { selectedChoice, pendingApprovalId } = approval;
      const choice = selectedChoiceOf(approval);
      if (selectedChoice === null || choice === undefined) {
        return;
      }
      const rows = yield* database
        .select({
          actionIndex: proposalActionRuns.actionIndex,
          state: proposalActionRuns.state,
        })
        .from(proposalActionRuns)
        .where(eq(proposalActionRuns.pendingApprovalId, pendingApprovalId));
      const states = new Map(
        rows.map(({ actionIndex, state }) => [actionIndex, state])
      );
      return {
        choiceIndex: selectedChoice,
        actionStates: choice.actions.map(
          (_, actionIndex) =>
            states.get(actionIndex) ??
            (runsAction(approval, actionIndex) ? "not_run" : "skipped")
        ),
      } satisfies ProposalRun;
    });

    const resultsOf = (pendingApprovalId: string) =>
      database
        .select({
          actionIndex: proposalActionRuns.actionIndex,
          result: proposalActionRuns.result,
        })
        .from(proposalActionRuns)
        .where(eq(proposalActionRuns.pendingApprovalId, pendingApprovalId))
        .pipe(
          Effect.map(
            (rows): ReadonlyMap<number, string | null> =>
              new Map(
                rows.map(({ actionIndex, result }) => [actionIndex, result])
              )
          )
        );

    return {
      resultsOf,
      start,
      startedIndexOf,
      settle,
      settleUnstarted,
      endedRunOf,
    };
  }
);

export class ProposalActionRuns extends Context.Service<
  ProposalActionRuns,
  Effect.Success<typeof makeProposalActionRuns>
>()("ProposalActionRuns") {
  static readonly layer = Layer.effect(
    ProposalActionRuns,
    makeProposalActionRuns
  );
}
