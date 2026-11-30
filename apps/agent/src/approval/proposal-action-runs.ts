import { and, eq } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { ApprovalRunRecord } from "./approval-answering.ts";
import { runRecordOf, outcomeResultText } from "./approval-run-record.ts";
import { proposalActionRuns } from "./pending-approvals-schema.ts";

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

    return { start, startedIndexOf, settle };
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
