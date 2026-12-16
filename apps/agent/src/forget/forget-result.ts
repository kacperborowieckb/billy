import { Effect, Schema } from "effect";

export const ForgottenResultSchema = Schema.Struct({
  status: Schema.Literal("forgotten"),
  forgetId: Schema.optionalKey(Schema.String),
  files: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  trackerEntries: Schema.Int.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(0))
  ),
  notes: Schema.Int,
  profileEntries: Schema.Int,
  routines: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  watches: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  goalPlans: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  cancelledSchedules: Schema.Int,
  cancelledApprovals: Schema.Int,
  cancelledEvents: Schema.Int,
  turns: Schema.Int,
  openSteps: Schema.mutable(Schema.Array(Schema.String)),
});

export type ForgottenResult = typeof ForgottenResultSchema.Type;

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
