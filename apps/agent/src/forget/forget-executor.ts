import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Context, DateTime, Effect, Layer } from "effect";

import { forgetJobs } from "../background-job/forget-jobs.ts";
import { raiseRevisionWhenItemsDeleted } from "../display-transcript/display-transcript.ts";
import {
  transcriptChanged,
  transcriptSinks,
} from "../display-transcript/transcript-sinks.ts";
import { unlinkRoutinesFromGoalPlans } from "../goal-plan/goal-plan-forget.ts";
import { Journal } from "../journal/journal.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import {
  deleteUndoneSavesOnForget,
  settleNightReviewAfterForget,
} from "../night-review/night-review-forget.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { forgetPlans, forgetRuns } from "../personal-agent/forget-schema.ts";
import { breakMainConversationPrefix } from "../personal-agent/prefix-cache.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { settlePlannedJobsAfterForget } from "../planned-job/planned-job-forget.ts";
import { deleteUnusedReminderChecksOnForget } from "../reminder-check/reminder-check-forget.ts";
import { Schedules } from "../schedule/schedules.ts";
import { settleStoredScriptsAfterForget } from "../stored-script/stored-script-forget.ts";
import {
  releaseCancelledFires,
  settleWatchesAfterForget,
} from "../trigger/trigger-forget.ts";
import { closeForgetGuard, openForgetGuard } from "./forget-guard.ts";
import { sameForgetScopeExceptOutcomes } from "./forget-outcome-entries.ts";
import { keepOnlyPickedRows } from "./forget-picked-rows.ts";
import { decodeForgetPlan, pickedOf, recordIdsOf } from "./forget-plan.ts";
import type { ForgetPlan, ForgetScope } from "./forget-plan.ts";
import { ForgetPlans } from "./forget-plans.ts";
import type { ForgetResult } from "./forget-result.ts";
import { forgetScopeOf, ForgetScopeRefused } from "./forget-scope.ts";
import { ForgetSteps } from "./forget-steps.ts";
import { applyOrderOf, treatmentFor } from "./forget-treatments.ts";
import { scanForJobs, scanForTurns } from "./reference-scan.ts";
import type { ScannedRow } from "./reference-scan.ts";
import { openApprovals, rowIdsInStates } from "./rows-in-states.ts";
import { mergedRows, rowsByStore } from "./store-rows.ts";

export const planGoneMessage =
  "The plan of this Forget is gone. Nothing was deleted. Tell the Owner that nothing was deleted, and ask what to forget.";

export const planChangedMessage =
  "The plan of this Forget does not match the tap. Nothing was deleted. Tell the Owner that nothing was deleted.";

export const scopeGrewNotice =
  "The set to forget grew after the preview, so nothing was deleted. Code made a new preview. The Owner gets it with an Approve and a Reject button after your reply. Say in one short line that the set grew and that nothing is deleted before the next tap. Never repeat the preview.";

export const scopeGoneNotice =
  "A Note or a Profile entry of the plan is gone, so nothing was deleted and no new preview exists. Tell the Owner in one short line. Ask what to forget.";

export interface ForgetRequest {
  readonly forgetId: string;
  readonly planHash: string;
  readonly pressEventId: string;
  readonly toolCallId: string;
}

export interface StoreCount {
  readonly store: string;
  readonly treatment: string;
  readonly rows: number;
}

interface RowsToTreat {
  readonly scope: ForgetScope;
  readonly jobRows: readonly ScannedRow[];
  readonly extraInboxRowIds: readonly number[];
}

interface Tombstone {
  readonly request: ForgetRequest;
  readonly approvalId: string;
  readonly scope: ForgetScope;
  readonly counts: readonly StoreCount[];
  readonly openSteps: readonly string[];
}

const makeForgetExecutor = Effect.gen(function* makeForgetExecutorEffect() {
  const storage = yield* AgentStorage;
  const { database } = storage;
  const journal = yield* Journal;
  const schedules = yield* Schedules;
  const forgetPlansService = yield* ForgetPlans;
  const forgetSteps = yield* ForgetSteps;
  const turnProgress = yield* TurnProgress;
  const sinks = yield* transcriptSinks;

  const planRowOf = Effect.fnUntraced(function* planRowOf(forgetId: string) {
    const [row] = yield* database
      .select()
      .from(forgetPlans)
      .where(eq(forgetPlans.forgetId, forgetId));
    return row;
  });

  const previewRowsOf = Effect.fnUntraced(function* previewRowsOf(
    plan: ForgetPlan
  ) {
    const rows = yield* scanForTurns({
      ids: plan.previewEventIds,
      previewEventIds: [],
    });
    return rowsByStore(rows);
  });

  const answeredEventIdsOf = Effect.fnUntraced(function* answeredEventIdsOf(
    turnEventIds: readonly string[]
  ) {
    const rows = yield* database.all<{ id: string }>(
      sql`SELECT json_extract(record, '$.eventId') AS id FROM journal_entries WHERE kind = 'AnsweredByTurn' AND json_extract(record, '$.turnEventId') IN (SELECT value FROM json_each(${JSON.stringify(turnEventIds)}))`
    );
    return rows.map(({ id }) => id);
  });

  const cancelOpenWork = Effect.fnUntraced(function* cancelOpenWork(
    scope: ForgetScope
  ) {
    yield* database.run(
      sql`UPDATE pending_approvals SET state = 'withdrawn' WHERE state IN ('draft', 'pending') AND pending_approval_id IN (SELECT value FROM json_each(${JSON.stringify(scope.pendingApprovalIds)}))`
    );
    yield* database.run(
      sql`UPDATE inbox_events SET state = 'done' WHERE state = 'pending' AND event_id IN (SELECT value FROM json_each(${JSON.stringify(scope.pendingEventIds)}))`
    );
  });

  const countOfTraceUses = Effect.fnUntraced(function* countOfTraceUses() {
    const [counted] = yield* database.all<{ total: number }>(
      sql`SELECT count(*) AS total FROM trace_request_part_uses`
    );
    return counted?.total ?? 0;
  });

  const applyTreatments = Effect.fnUntraced(function* applyTreatments(
    plan: ForgetPlan,
    { scope, jobRows, extraInboxRowIds }: RowsToTreat
  ) {
    const previewRows = yield* previewRowsOf(plan);
    const byStore = mergedRows(scope, [
      ...previewRows,
      ...rowsByStore(jobRows),
    ]);
    yield* keepOnlyPickedRows(byStore, scope);
    const inbox = byStore.get("inbox_events") ?? new Set<number>();
    for (const rowId of extraInboxRowIds) {
      inbox.add(rowId);
    }
    byStore.set("inbox_events", inbox);
    const forgottenIds = [...recordIdsOf(scope), ...scope.pendingApprovalIds];
    const counts: StoreCount[] = [];
    for (const store of applyOrderOf([...byStore.keys()])) {
      const treated = treatmentFor(store);
      const rowIds = [...(byStore.get(store) ?? [])].toSorted(
        (first, second) => first - second
      );
      if (treated !== undefined && rowIds.length > 0) {
        yield* treated.apply({ rowIds, forgottenIds });
        counts.push({
          store,
          treatment: treated.treatment,
          rows: rowIds.length,
        });
      }
    }
    return counts;
  });

  const inboxRowsOfAnsweredEvents = Effect.fnUntraced(
    function* inboxRowsOfAnsweredEvents(turnEventIds: readonly string[]) {
      const answered = yield* answeredEventIdsOf(turnEventIds);
      const rows = yield* database.all<{ rowId: number }>(
        sql`SELECT rowid AS rowId FROM inbox_events WHERE event_id IN (SELECT value FROM json_each(${JSON.stringify(answered)}))`
      );
      return rows.map(({ rowId }) => rowId);
    }
  );

  const countedDeletion = Effect.fnUntraced(function* countedDeletion(
    store: string,
    where: SQL
  ) {
    const [counted] = yield* database.all<{ total: number }>(
      sql`SELECT count(*) AS total FROM ${sql.raw(store)} WHERE ${where}`
    );
    yield* database.run(sql`DELETE FROM ${sql.raw(store)} WHERE ${where}`);
    return { store, treatment: "delete", rows: counted?.total ?? 0 };
  });

  const removeLeftovers = Effect.fnUntraced(function* removeLeftovers(
    forgetId: string,
    scope: ForgetScope
  ) {
    const noteIds = JSON.stringify(scope.noteIds);
    const planIds = JSON.stringify(recordIdsOf(scope));
    const stalePlans = sql`forget_id = ${forgetId} OR EXISTS (SELECT 1 FROM json_each(${planIds}) AS id WHERE instr(forget_plans.plan, id.value) > 0)`;
    const staleApprovals = yield* database.all<{ rowId: number }>(
      sql`SELECT rowid AS rowId FROM pending_approvals WHERE pending_approval_id IN (SELECT pending_approval_id FROM forget_plans WHERE ${stalePlans})`
    );
    const redactApprovals = treatmentFor("pending_approvals");
    if (redactApprovals !== undefined && staleApprovals.length > 0) {
      yield* redactApprovals.apply({
        rowIds: staleApprovals.map(({ rowId }) => rowId),
        forgottenIds: [],
      });
    }
    const removed = [
      yield* countedDeletion("conversation_messages", sql`kind = 'summary'`),
      yield* countedDeletion("mcp_read_ids", sql`event_id IS NULL`),
      yield* countedDeletion(
        "trace_request_parts",
        sql`NOT EXISTS (SELECT 1 FROM trace_request_part_uses u WHERE u.kind = trace_request_parts.kind AND u.task = trace_request_parts.task AND u.hash = trace_request_parts.hash)`
      ),
      yield* countedDeletion(
        "notes_fts",
        sql`note_id IN (SELECT value FROM json_each(${noteIds}))`
      ),
      yield* countedDeletion("forget_plans", stalePlans),
    ];
    yield* database.run(
      sql`INSERT INTO notes_fts(notes_fts) VALUES('optimize')`
    );
    yield* database.run(
      sql`INSERT INTO files_fts(files_fts) VALUES('optimize')`
    );
    return removed.filter(({ rows }) => rows > 0);
  });

  const writeTombstone = Effect.fnUntraced(function* writeTombstone({
    request,
    approvalId,
    scope,
    counts,
    openSteps,
  }: Tombstone) {
    const forgottenAt = DateTime.formatIso(yield* DateTime.now);
    yield* journal.append({
      _tag: "Forgotten",
      eventId: request.pressEventId,
      forgetId: request.forgetId,
      forgottenAt,
      pendingApprovalId: approvalId,
      storeCounts: counts,
      noteIds: scope.noteIds,
      profileEntryIds: scope.profileEntryIds,
      routineIds: scope.routineIds,
      scheduleIds: scope.scheduleIds,
      fileIds: scope.fileIds,
      triggerIds: scope.triggerIds,
      goalPlanIds: scope.goalPlanIds,
      openSteps,
    });
    for (const step of openSteps) {
      yield* database
        .insert(forgetRuns)
        .values({ forgetId: request.forgetId, step, recordedAt: forgottenAt });
    }
  });

  const forgetInOneTransaction = Effect.fnUntraced(
    function* forgetInOneTransaction(
      request: ForgetRequest,
      plan: ForgetPlan,
      approvalId: string
    ) {
      const jobRows = yield* scanForJobs(plan.scope.jobIds);
      const scope = {
        ...plan.scope,
        pendingApprovalIds: [
          ...plan.scope.pendingApprovalIds,
          ...(yield* rowIdsInStates(openApprovals, jobRows)),
        ],
      };
      const turnEventIds = [...scope.turnEventIds, ...plan.previewEventIds];
      const extraInbox = yield* inboxRowsOfAnsweredEvents(turnEventIds);
      const openSteps = forgetSteps.steps
        .filter(({ isNeededFor }) => isNeededFor?.(scope) ?? true)
        .map(({ name }) => name);
      yield* openForgetGuard({ forgetId: request.forgetId, approvalId });
      yield* releaseCancelledFires(scope.pendingEventIds);
      yield* cancelOpenWork(scope);
      yield* turnProgress.forgetSettled(
        yield* forgetJobs(database, request.forgetId, scope.jobIds)
      );
      const usesBefore = yield* countOfTraceUses();
      const treated = yield* applyTreatments(plan, {
        scope,
        jobRows,
        extraInboxRowIds: extraInbox,
      });
      yield* raiseRevisionWhenItemsDeleted(database, request.forgetId, treated);
      const checkTraces = yield* settleWatchesAfterForget(scope);
      yield* settleStoredScriptsAfterForget();
      yield* unlinkRoutinesFromGoalPlans(scope.routineIds);
      yield* settlePlannedJobsAfterForget();
      yield* settleNightReviewAfterForget();
      yield* deleteUndoneSavesOnForget();
      yield* deleteUnusedReminderChecksOnForget();
      yield* breakMainConversationPrefix(database, "stub_in_turn_before");
      const leftovers = yield* removeLeftovers(request.forgetId, scope);
      const traceUses = {
        store: "trace_request_part_uses",
        treatment: "delete",
        rows: usesBefore - (yield* countOfTraceUses()),
      };
      const counts = [
        ...treated,
        ...checkTraces,
        ...leftovers,
        ...(traceUses.rows > 0 ? [traceUses] : []),
      ];
      yield* writeTombstone({
        request,
        approvalId,
        scope,
        counts,
        openSteps,
      });
      yield* closeForgetGuard();
      return { counts, openSteps };
    }
  );

  const previewAgain = Effect.fnUntraced(function* previewAgain(
    request: ForgetRequest,
    plan: ForgetPlan
  ) {
    const previewed = yield* forgetPlansService
      .preview({
        ...pickedOf(plan),
        turnEventId: request.pressEventId,
        toolCallId: request.toolCallId,
        trustLevel: "owner",
        continuesForgetId: request.forgetId,
      })
      .pipe(
        Effect.map(({ pendingApprovalId }): ForgetResult => ({
          status: "scope_grew",
          pendingApprovalId,
          notice: scopeGrewNotice,
        })),
        Effect.catchTag("ForgetScopeRefused", () =>
          Effect.succeed<ForgetResult>({
            status: "scope_gone",
            notice: scopeGoneNotice,
          })
        )
      );
    return previewed;
  });

  const execute = (request: ForgetRequest) =>
    database
      .transaction(() =>
        Effect.gen(function* executeEffect() {
          const row = yield* planRowOf(request.forgetId);
          if (row === undefined) {
            return yield* new ToolFailed({ message: planGoneMessage });
          }
          if (row.planHash !== request.planHash) {
            return yield* new ToolFailed({ message: planChangedMessage });
          }
          const plan = decodeForgetPlan(row.plan);
          const rescanned = yield* forgetScopeOf({
            ...pickedOf(plan),
            previewEventIds: plan.previewEventIds,
          }).pipe(
            Effect.catchTag(
              "ForgetScopeRefused",
              (refused: ForgetScopeRefused) => Effect.succeed(refused)
            )
          );
          if (rescanned instanceof ForgetScopeRefused) {
            return yield* previewAgain(request, plan);
          }
          if (!(yield* sameForgetScopeExceptOutcomes(plan.scope, rescanned))) {
            return yield* previewAgain(request, plan);
          }
          const { openSteps } = yield* forgetInOneTransaction(
            request,
            { ...plan, scope: rescanned },
            row.pendingApprovalId
          );
          return {
            status: "forgotten",
            forgetId: request.forgetId,
            files: plan.scope.fileIds.length,
            trackerEntries: plan.scope.trackerEntryIds.length,
            notes: plan.scope.noteIds.length,
            profileEntries: plan.scope.profileEntryIds.length,
            routines: plan.scope.routineIds.length,
            watches: plan.scope.triggerIds.length,
            goalPlans: plan.scope.goalPlanIds.length,
            cancelledSchedules: plan.scope.cancelledScheduleIds.length,
            cancelledApprovals: plan.scope.pendingApprovalIds.length,
            cancelledEvents: plan.scope.pendingEventIds.length,
            turns: plan.scope.turnEventIds.length,
            openSteps: [...openSteps],
          } satisfies ForgetResult;
        }).pipe(Effect.provideService(AgentStorage, storage))
      )
      .pipe(
        Effect.tap((result) =>
          result.status === "forgotten"
            ? Effect.andThen(
                schedules.rearmWithoutFailing,
                transcriptChanged(sinks)
              )
            : Effect.void
        )
      );

  return { execute };
});

export class ForgetExecutor extends Context.Service<
  ForgetExecutor,
  Effect.Success<typeof makeForgetExecutor>
>()("ForgetExecutor") {
  static readonly layer = Layer.effect(ForgetExecutor, makeForgetExecutor);
}
