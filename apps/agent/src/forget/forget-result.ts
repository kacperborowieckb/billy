import { Effect, Schema } from "effect";

import type { ForgetScope } from "./forget-plan.ts";

export const ForgottenResultSchema = Schema.Struct({
  status: Schema.Literal("forgotten"),
  forgetId: Schema.optionalKey(Schema.String),
  files: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  trackerEntries: Schema.Int.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(0))
  ),
  notes: Schema.Int,
  profileEntries: Schema.Int,
  contactDetailValues: Schema.Int.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(0))
  ),
  routines: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  watches: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  goalPlans: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  pages: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  changedPages: Schema.Int.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(0))
  ),
  cancelledSchedules: Schema.Int,
  cancelledApprovals: Schema.Int,
  cancelledEvents: Schema.Int,
  turns: Schema.Int,
  openSteps: Schema.mutable(Schema.Array(Schema.String)),
});

export type ForgottenResult = typeof ForgottenResultSchema.Type;

export const forgottenResultOf = (
  scope: ForgetScope,
  {
    forgetId,
    openSteps,
  }: { readonly forgetId: string; readonly openSteps: readonly string[] }
): ForgottenResult => ({
  status: "forgotten",
  forgetId,
  files: scope.fileIds.length,
  trackerEntries: scope.trackerEntryIds.length,
  notes: scope.noteIds.length,
  profileEntries: scope.profileEntryIds.length,
  contactDetailValues: scope.contactDetailIds.length,
  routines: scope.routineIds.length,
  watches: scope.triggerIds.length,
  goalPlans: scope.goalPlanIds.length,
  pages: scope.pageIds.length,
  changedPages: scope.changedPageIds.length,
  cancelledSchedules: scope.cancelledScheduleIds.length,
  cancelledApprovals: scope.pendingApprovalIds.length,
  cancelledEvents: scope.pendingEventIds.length,
  turns: scope.turnEventIds.length,
  openSteps: [...openSteps],
});

export const ForgetResultSchema = Schema.Union([
  ForgottenResultSchema,
  Schema.Struct({
    status: Schema.Literal("scope_grew"),
    pendingApprovalId: Schema.String,
    notice: Schema.String,
  }),
  Schema.Struct({
    status: Schema.Literal("scope_gone"),
    notice: Schema.String,
  }),
]);

export type ForgetResult = typeof ForgetResultSchema.Type;

export const decodeForgottenResult = Schema.decodeUnknownOption(
  Schema.fromJsonString(ForgottenResultSchema)
);
