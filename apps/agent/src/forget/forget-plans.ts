import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { Context, DateTime, Duration, Effect, Layer } from "effect";

import { pendingApprovals } from "../approval/pending-approvals-schema.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { namesOfPages } from "../billy-page/billy-page-forget.ts";
import type { ContactDetailName } from "../contact-details/contact-detail-names.ts";
import { namesOfContactDetails } from "../contact-details/contact-details-forget.ts";
import { Journal } from "../journal/journal.ts";
import type { TrustLevel } from "../notes/note.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { forgetPlans } from "../personal-agent/forget-schema.ts";
import {
  decodeForgetPlan,
  encodeForgetPlan,
  forgetScopeHashOf,
} from "./forget-plan.ts";
import type { ForgetPlan, ForgetScope } from "./forget-plan.ts";
import {
  forgetPlanExpiryMinutes,
  forgetPlanSummary,
  forgetPreviewText,
} from "./forget-preview-text.ts";
import { forgetScopeOf } from "./forget-scope.ts";

export const forgetExecuteToolName = "forget_execute";

export const forgetPlanExpiryMillis = Duration.toMillis(
  Duration.minutes(forgetPlanExpiryMinutes)
);

export interface ForgetPreviewRequest {
  readonly noteIds: readonly string[];
  readonly profileEntryIds: readonly string[];
  readonly contactDetailNames: readonly ContactDetailName[];
  readonly routineIds: readonly string[];
  readonly fileIds: readonly string[];
  readonly triggerIds: readonly string[];
  readonly goalPlanIds: readonly string[];
  readonly turnEventId: string;
  readonly toolCallId: string;
  readonly trustLevel: TrustLevel;
  readonly continuesForgetId?: string | undefined;
}

export interface ForgetPreviewed {
  readonly pendingApprovalId: string;
  readonly forgetId: string;
  readonly noteCount: number;
  readonly profileEntryCount: number;
  readonly contactDetailCount: number;
  readonly routineCount: number;
  readonly fileCount: number;
  readonly watchCount: number;
  readonly goalPlanCount: number;
  readonly turnCount: number;
  readonly cancelledScheduleCount: number;
  readonly replacedEarlierPlan: boolean;
}

const idList = (ids: readonly string[]) => JSON.stringify(ids);

const makeForgetPlans = Effect.gen(function* makeForgetPlansEffect() {
  const storage = yield* AgentStorage;
  const { database } = storage;
  const journal = yield* Journal;
  const approvals = yield* PendingApprovals;

  const openPlan = Effect.fnUntraced(function* openPlan() {
    const now = DateTime.formatIso(yield* DateTime.now);
    const rows = yield* database
      .select({
        plan: forgetPlans.plan,
        pendingApprovalId: pendingApprovals.pendingApprovalId,
        state: pendingApprovals.state,
      })
      .from(forgetPlans)
      .innerJoin(
        pendingApprovals,
        eq(pendingApprovals.pendingApprovalId, forgetPlans.pendingApprovalId)
      )
      .where(
        and(
          eq(pendingApprovals.kind, "forget_plan"),
          inArray(pendingApprovals.state, ["draft", "pending"]),
          gt(pendingApprovals.expiresAt, now)
        )
      );
    const [row] = rows;
    return row === undefined
      ? undefined
      : {
          plan: decodeForgetPlan(row.plan),
          pendingApprovalId: row.pendingApprovalId,
          state: row.state,
        };
  });

  const planOf = Effect.fnUntraced(function* planOf(forgetId: string) {
    const [row] = yield* database
      .select({ plan: forgetPlans.plan })
      .from(forgetPlans)
      .where(eq(forgetPlans.forgetId, forgetId));
    return row === undefined ? undefined : decodeForgetPlan(row.plan);
  });

  const replaceOpenPlan = Effect.fnUntraced(function* replaceOpenPlan(
    eventId: string,
    open: { readonly pendingApprovalId: string; readonly state: string }
  ) {
    if (open.state === "draft") {
      yield* database
        .delete(pendingApprovals)
        .where(eq(pendingApprovals.pendingApprovalId, open.pendingApprovalId));
      return;
    }
    yield* database
      .update(pendingApprovals)
      .set({ state: "withdrawn" })
      .where(
        and(
          eq(pendingApprovals.pendingApprovalId, open.pendingApprovalId),
          eq(pendingApprovals.state, "pending")
        )
      );
    yield* journal.append({
      _tag: "ApprovalWithdrawn",
      eventId,
      pendingApprovalId: open.pendingApprovalId,
    });
  });

  const previewTexts = Effect.fnUntraced(function* previewTexts({
    noteIds,
    profileEntryIds,
    contactDetailIds,
    routineIds,
    fileIds,
    triggerIds,
    goalPlanIds,
    pageIds,
    changedPageIds,
    cancelledScheduleIds: scheduleIds,
  }: ForgetScope) {
    const notes = yield* database.all<{ text: string; replaced: number }>(
      sql`SELECT text, coalesce(replaced_by_note_id IN (SELECT value FROM json_each(${idList(noteIds)})), 0) AS replaced FROM notes WHERE note_id IN (SELECT value FROM json_each(${idList(noteIds)})) ORDER BY captured_at, note_id`
    );
    const entries = yield* database.all<{ text: string }>(
      sql`SELECT text FROM profile_entries WHERE entry_id IN (SELECT value FROM json_each(${idList(profileEntryIds)})) ORDER BY added_at, entry_id`
    );
    const routineRows = yield* database.all<{ name: string }>(
      sql`SELECT name FROM routines WHERE routine_id IN (SELECT value FROM json_each(${idList(routineIds)})) ORDER BY created_at, routine_id`
    );
    const fileRows = yield* database.all<{ name: string }>(
      sql`SELECT name FROM files WHERE file_id IN (SELECT value FROM json_each(${idList(fileIds)})) ORDER BY created_at, file_id`
    );
    const watchRows = yield* database.all<{ label: string }>(
      sql`SELECT v.label AS label FROM triggers t JOIN trigger_versions v ON v.trigger_id = t.trigger_id AND v.version = t.version WHERE t.trigger_id IN (SELECT value FROM json_each(${idList(triggerIds)})) ORDER BY t.created_at, t.trigger_id`
    );
    const goalRows = yield* database.all<{ goal: string }>(
      sql`SELECT goal FROM goal_plans WHERE goal_plan_id IN (SELECT value FROM json_each(${idList(goalPlanIds)})) ORDER BY created_at, goal_plan_id`
    );
    const pageNames = yield* namesOfPages(pageIds);
    const changedPageNames = yield* namesOfPages(changedPageIds);
    const actions = yield* database.all<{ action: string; text: string }>(
      sql`SELECT action, text FROM schedules WHERE schedule_id IN (SELECT value FROM json_each(${idList(scheduleIds)}))`
    );
    return {
      noteTexts: notes
        .filter(({ replaced }) => replaced === 0)
        .map(({ text }) => text),
      replacedNoteTexts: notes
        .filter(({ replaced }) => replaced === 1)
        .map(({ text }) => text),
      contactDetailNames: yield* namesOfContactDetails(contactDetailIds),
      profileTexts: entries.map(({ text }) => text),
      routineNames: routineRows.map(({ name }) => name),
      fileNames: fileRows.map(({ name }) => name),
      watchLabels: watchRows.map(({ label }) => label),
      pageNames,
      changedPageNames,
      goals: goalRows.map(({ goal }) => goal),
      reminderTexts: actions
        .filter(({ action }) => action === "send_text")
        .map(({ text }) => text),
      taskTexts: actions
        .filter(({ action }) => action === "run_prompt")
        .map(({ text }) => text),
      checkInCount: actions.filter(({ action }) => action === "check_in")
        .length,
    };
  });

  const preview = ({
    noteIds,
    profileEntryIds,
    contactDetailNames,
    routineIds,
    fileIds,
    triggerIds,
    goalPlanIds,
    turnEventId,
    toolCallId,
    trustLevel,
    continuesForgetId,
  }: ForgetPreviewRequest) =>
    database.transaction(() =>
      Effect.gen(function* previewEffect() {
        const open = yield* openPlan();
        const earlier =
          open?.plan ??
          (continuesForgetId === undefined
            ? undefined
            : yield* planOf(continuesForgetId));
        const forgetId = earlier?.forgetId ?? crypto.randomUUID();
        const previewEventIds = [
          ...new Set([...(earlier?.previewEventIds ?? []), turnEventId]),
        ];
        const scope = yield* forgetScopeOf({
          noteIds,
          profileEntryIds,
          contactDetailNames,
          routineIds,
          fileIds,
          triggerIds,
          goalPlanIds,
          previewEventIds,
        });
        const texts = yield* previewTexts(scope);
        if (open !== undefined) {
          yield* replaceOpenPlan(turnEventId, open);
        }
        const planHash = yield* forgetScopeHashOf(scope);
        const now = yield* DateTime.now;
        const draft = yield* approvals.draft({
          turnEventId,
          toolCallId,
          toolName: forgetExecuteToolName,
          frozenInput: { forgetId, planHash },
          summary: forgetPlanSummary(scope),
          ownerSummary: forgetPreviewText(scope, texts),
          callClass: "AlwaysAsk",
          trustLevel,
          forgetPlan: true,
          expiresAt: DateTime.addDuration(
            now,
            Duration.millis(forgetPlanExpiryMillis)
          ),
        });
        const plan: ForgetPlan = {
          forgetId,
          previewEventIds,
          picked: {
            noteIds,
            profileEntryIds,
            contactDetailNames,
            routineIds,
            fileIds,
            triggerIds,
            goalPlanIds,
          },
          scope,
        };
        const row = {
          forgetId,
          pendingApprovalId: draft.pendingApprovalId,
          planHash,
          plan: encodeForgetPlan(plan),
          createdAt: DateTime.formatIso(now),
        };
        yield* database
          .insert(forgetPlans)
          .values(row)
          .onConflictDoUpdate({ target: forgetPlans.forgetId, set: row });
        return {
          pendingApprovalId: draft.pendingApprovalId,
          forgetId,
          noteCount: scope.noteIds.length,
          profileEntryCount: scope.profileEntryIds.length,
          contactDetailCount: texts.contactDetailNames.length,
          routineCount: scope.routineIds.length,
          fileCount: scope.fileIds.length,
          watchCount: scope.triggerIds.length,
          goalPlanCount: scope.goalPlanIds.length,
          turnCount: scope.turnEventIds.length,
          cancelledScheduleCount: scope.cancelledScheduleIds.length,
          replacedEarlierPlan: open !== undefined,
        } satisfies ForgetPreviewed;
      }).pipe(Effect.provideService(AgentStorage, storage))
    );

  return { preview };
});

export class ForgetPlans extends Context.Service<
  ForgetPlans,
  Effect.Success<typeof makeForgetPlans>
>()("ForgetPlans") {
  static readonly layer = Layer.effect(ForgetPlans, makeForgetPlans);
}
