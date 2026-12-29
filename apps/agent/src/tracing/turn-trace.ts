import { and, asc, desc, eq, gt, lte } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import { jobOrigins } from "../background-job/background-job-values.ts";
import { JobParentSchema } from "../background-job/job-parent.ts";
import { storedContactDetailMask } from "../contact-details/contact-detail-mask.ts";
import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import { nightReviewSteps } from "../night-review/night-review-values.ts";
import { StepOutcomeSchema } from "../night-review/step-outcome.ts";
import { OwnerIdSchema } from "../owner-id.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { turnTraces } from "../personal-agent/storage-schema.ts";
import {
  proactiveFoldReasons,
  proactiveHoldReasons,
  turnResults,
} from "../personal-agent/storage-values.ts";
import { withChangedPlainText, withChangedText } from "../schema-text.ts";
import { modelTraceFields } from "./model-trace-fields.ts";
import { OfferedToolsSchema } from "./offered-tools.ts";
import type { StepResponse } from "./step-response.ts";
import { storeRequestParts } from "./trace-request-parts.ts";
import { storeStepResponses } from "./trace-step-responses.ts";
import type { RequestPart } from "./traced-request.ts";

const ReplyTraceBodySchema = Schema.Struct({
  task: Schema.Literal("reply"),
  ...modelTraceFields,
});

const ScheduledTaskTraceBodySchema = Schema.Struct({
  task: Schema.Literal("scheduled_task"),
  scheduleId: Schema.String,
  dueAt: Schema.String,
  ...modelTraceFields,
});

const TriggerTraceBodySchema = Schema.Struct({
  task: Schema.Literal("trigger"),
  triggerId: Schema.String,
  version: Schema.Number,
  ...modelTraceFields,
});

const TriggerCheckTraceBodySchema = Schema.Struct({
  task: Schema.Literal("trigger_check"),
  triggerId: Schema.String,
  version: Schema.Number,
  script: Schema.String,
  rowIds: Schema.Array(Schema.String),
  read: Schema.optionalKey(Schema.String),
  inputHash: Schema.NullOr(Schema.String),
  matches: Schema.String,
  failureKind: Schema.NullOr(Schema.String),
});

const StoredScriptRunTraceBodySchema = Schema.Struct({
  task: Schema.Literal("stored_script_run"),
  storedScriptId: Schema.String,
  version: Schema.Number,
  script: Schema.String,
  rowIds: Schema.Array(Schema.String),
  read: Schema.optionalKey(Schema.String),
  inputHash: Schema.NullOr(Schema.String),
  intents: Schema.Array(
    Schema.Struct({
      callId: Schema.String,
      tool: Schema.String,
      outcome: Schema.String,
      pendingApprovalId: Schema.NullOr(Schema.String),
    })
  ),
  failureKind: Schema.NullOr(Schema.String),
});

const ProactiveTraceBodySchema = Schema.Struct({
  task: Schema.Literal("proactive"),
  scheduleId: Schema.String,
  dueAt: Schema.String,
  dailyCostBudgetUsd: Schema.optionalKey(Schema.Number),
  costSpentBeforeUsd: Schema.optionalKey(Schema.Number),
  dailyTokenBudget: Schema.optionalKey(Schema.Number),
  tokensSpentBefore: Schema.optionalKey(Schema.Number),
  ...modelTraceFields,
});

const ProactiveHoldTraceBodySchema = Schema.Struct({
  task: Schema.Literal("proactive_hold"),
  scheduleId: Schema.String,
  dueAt: Schema.String,
  heldUntil: Schema.String,
  reason: Schema.Literals(proactiveHoldReasons),
});

const ProactiveFoldTraceBodySchema = Schema.Struct({
  task: Schema.Literal("proactive_fold"),
  scheduleId: Schema.String,
  dueAt: Schema.String,
  openLoopIds: Schema.Array(Schema.String),
  reason: Schema.Literals(proactiveFoldReasons),
  budget: Schema.optionalKey(Schema.Number),
  used: Schema.optionalKey(Schema.Number),
});

const ScheduledTaskSkipTraceBodySchema = Schema.Struct({
  task: Schema.Literal("scheduled_task_skip"),
  scheduleId: Schema.String,
  dueAt: Schema.String,
  dailyCostBudgetUsd: Schema.optionalKey(Schema.Number),
  costSpentUsd: Schema.optionalKey(Schema.Number),
  dailyTokenBudget: Schema.optionalKey(Schema.Number),
  tokensSpent: Schema.optionalKey(Schema.Number),
  text: Schema.String,
});

const ReminderDeliveryTraceBodySchema = Schema.Struct({
  task: Schema.Literal("reminder_delivery"),
  scheduleId: Schema.String,
  dueAt: Schema.String,
  late: Schema.Boolean.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(false))
  ),
  text: Schema.String,
  channelMessageId: Schema.NullOr(Schema.String),
  error: Schema.NullOr(Schema.String),
  latencyMillis: Schema.Number,
});

const JobTurnTraceBodySchema = Schema.Struct({
  task: Schema.Literal("job_turn"),
  jobId: Schema.String,
  jobStart: Schema.optionalKey(Schema.Literals(jobOrigins)),
  parent: Schema.optionalKey(JobParentSchema),
  stepNumber: Schema.Number,
  part: Schema.optionalKey(Schema.Number),
  offeredTools: Schema.optionalKey(OfferedToolsSchema),
  ...modelTraceFields,
});

const NightReviewTraceBodySchema = Schema.Struct({
  task: Schema.Literal("night_review"),
  scheduleId: Schema.String,
  dueAt: Schema.String,
  reviewSteps: Schema.Array(
    Schema.Struct({
      step: Schema.Literals(nightReviewSteps),
      ...StepOutcomeSchema.fields,
    })
  ),
});

const TraceBodySchema = Schema.Union([
  ReplyTraceBodySchema,
  ScheduledTaskTraceBodySchema,
  ProactiveTraceBodySchema,
  ProactiveHoldTraceBodySchema,
  ProactiveFoldTraceBodySchema,
  ScheduledTaskSkipTraceBodySchema,
  ReminderDeliveryTraceBodySchema,
  JobTurnTraceBodySchema,
  TriggerTraceBodySchema,
  TriggerCheckTraceBodySchema,
  StoredScriptRunTraceBodySchema,
  NightReviewTraceBodySchema,
]);

const traceFields = {
  eventId: Schema.String,
  result: Schema.Literals(turnResults),
};

export const ReplyTurnTraceSchema = Schema.Struct({
  ...traceFields,
  ...ReplyTraceBodySchema.fields,
});

export const ScheduledTaskTurnTraceSchema = Schema.Struct({
  ...traceFields,
  ...ScheduledTaskTraceBodySchema.fields,
});

export const TriggerTurnTraceSchema = Schema.Struct({
  ...traceFields,
  ...TriggerTraceBodySchema.fields,
});

export const TriggerCheckTraceSchema = Schema.Struct({
  ...traceFields,
  ...TriggerCheckTraceBodySchema.fields,
});

export const StoredScriptRunTraceSchema = Schema.Struct({
  ...traceFields,
  ...StoredScriptRunTraceBodySchema.fields,
});

export const NightReviewTraceSchema = Schema.Struct({
  ...traceFields,
  ...NightReviewTraceBodySchema.fields,
});

export const ProactiveTurnTraceSchema = Schema.Struct({
  ...traceFields,
  ...ProactiveTraceBodySchema.fields,
});

export const ProactiveHoldTurnTraceSchema = Schema.Struct({
  ...traceFields,
  ...ProactiveHoldTraceBodySchema.fields,
});

export const ProactiveFoldTurnTraceSchema = Schema.Struct({
  ...traceFields,
  ...ProactiveFoldTraceBodySchema.fields,
});

export const ScheduledTaskSkipTurnTraceSchema = Schema.Struct({
  ...traceFields,
  ...ScheduledTaskSkipTraceBodySchema.fields,
});

export const ReminderDeliveryTurnTraceSchema = Schema.Struct({
  ...traceFields,
  ...ReminderDeliveryTraceBodySchema.fields,
});

export const JobTurnTraceSchema = Schema.Struct({
  ...traceFields,
  ...JobTurnTraceBodySchema.fields,
});

export const TurnTraceSchema = Schema.Union([
  ReplyTurnTraceSchema,
  ScheduledTaskTurnTraceSchema,
  ProactiveTurnTraceSchema,
  ProactiveHoldTurnTraceSchema,
  ProactiveFoldTurnTraceSchema,
  ScheduledTaskSkipTurnTraceSchema,
  ReminderDeliveryTurnTraceSchema,
  JobTurnTraceSchema,
  TriggerTurnTraceSchema,
  TriggerCheckTraceSchema,
  StoredScriptRunTraceSchema,
  NightReviewTraceSchema,
]);

export type ReplyTurnTrace = typeof ReplyTurnTraceSchema.Type;

export type ScheduledTaskTurnTrace = typeof ScheduledTaskTurnTraceSchema.Type;

export type TriggerTurnTrace = typeof TriggerTurnTraceSchema.Type;

export type ProactiveTurnTrace = typeof ProactiveTurnTraceSchema.Type;

export type ProactiveHoldTurnTrace = typeof ProactiveHoldTurnTraceSchema.Type;

export type ReminderDeliveryTurnTrace =
  typeof ReminderDeliveryTurnTraceSchema.Type;

export type JobTurnTrace = typeof JobTurnTraceSchema.Type;

export type TurnTrace = typeof TurnTraceSchema.Type;

export type ModelTurnTrace =
  | ReplyTurnTrace
  | ScheduledTaskTurnTrace
  | ProactiveTurnTrace
  | TriggerTurnTrace;

export type ModelRunTrace = ModelTurnTrace | JobTurnTrace;

export type EventTurnTrace = Exclude<TurnTrace, ModelRunTrace>;

export interface StoredTurnTrace<Trace extends TurnTrace = TurnTrace> {
  readonly sequence: number;
  readonly ownerId: OwnerId;
  readonly recordedAt: string;
  readonly trace: Trace;
}

export type StoredReplyTurnTrace = StoredTurnTrace<ReplyTurnTrace>;

const BodyJsonSchema = Schema.fromJsonString(TraceBodySchema);

const encodeBody = Schema.encodeUnknownSync(BodyJsonSchema);

const maskedBodyOf = (
  body: typeof TraceBodySchema.Type,
  mask: TextMask | undefined
) =>
  mask === undefined ? body : withChangedText(TraceBodySchema.ast, body, mask);

const maskedPartOf = (part: RequestPart, mask: TextMask): RequestPart => ({
  ...part,
  content:
    part.kind === "system"
      ? mask(part.content)
      : JSON.stringify(withChangedPlainText(JSON.parse(part.content), mask)),
});

const decodeBody = Schema.decodeUnknownSync(BodyJsonSchema);

const toStoredTrace = (
  row: typeof turnTraces.$inferSelect
): StoredTurnTrace => ({
  sequence: row.sequence,
  ownerId: OwnerIdSchema.make(row.ownerId),
  recordedAt: row.recordedAt,
  trace: {
    eventId: row.eventId,
    result: row.result,
    ...decodeBody(row.record),
  },
});

export interface ModelTurnRecord {
  readonly trace: ModelRunTrace;
  readonly requestParts: readonly RequestPart[];
  readonly stepResponses: readonly (StepResponse | undefined)[];
}

const makeTurnTraces = (ownerId: OwnerId) =>
  Effect.gen(function* makeTurnTracesEffect() {
    const { database } = yield* AgentStorage;

    const insertTrace = Effect.fnUntraced(function* insertTrace({
      eventId,
      result,
      ...body
    }: TurnTrace) {
      const mask = yield* storedContactDetailMask(database);
      const recordedAt = DateTime.formatIso(yield* DateTime.now);
      const [inserted] = yield* database
        .insert(turnTraces)
        .values({
          ownerId,
          recordedAt,
          eventId,
          result,
          record: encodeBody(maskedBodyOf(body, mask)),
        })
        .returning({ sequence: turnTraces.sequence });
      return { sequence: inserted?.sequence, recordedAt, mask };
    });

    const record = (trace: EventTurnTrace) =>
      insertTrace(trace).pipe(Effect.asVoid);

    const recordModelTurn = ({
      trace,
      requestParts,
      stepResponses,
    }: ModelTurnRecord) =>
      database.transaction(() =>
        insertTrace(trace).pipe(
          Effect.flatMap(({ sequence, recordedAt, mask }) =>
            sequence === undefined
              ? Effect.die("The Trace insert returned no sequence")
              : storeRequestParts(database, {
                  parts:
                    mask === undefined
                      ? requestParts
                      : requestParts.map((part) => maskedPartOf(part, mask)),
                  traceSequence: sequence,
                  usedAt: recordedAt,
                }).pipe(
                  Effect.andThen(
                    storeStepResponses(database, {
                      traceSequence: sequence,
                      eventId: trace.eventId,
                      steps: trace.steps,
                      responses: stepResponses,
                      mask,
                    })
                  )
                )
          )
        )
      );

    const read = database
      .select()
      .from(turnTraces)
      .orderBy(asc(turnTraces.sequence))
      .pipe(Effect.map((rows) => rows.map(toStoredTrace)));

    const readForEvent = (eventId: string) =>
      database
        .select()
        .from(turnTraces)
        .where(eq(turnTraces.eventId, eventId))
        .orderBy(asc(turnTraces.sequence))
        .pipe(Effect.map((rows) => rows.map(toStoredTrace)));

    const readSequence = (sequence: number) =>
      database
        .select()
        .from(turnTraces)
        .where(eq(turnTraces.sequence, sequence))
        .pipe(Effect.map((rows) => rows.map(toStoredTrace).at(0)));

    const readNewest = ({
      since,
      until,
      limit,
    }: {
      readonly since?: string | undefined;
      readonly until?: string | undefined;
      readonly limit: number;
    }) =>
      database
        .select()
        .from(turnTraces)
        .where(
          and(
            since === undefined ? undefined : gt(turnTraces.recordedAt, since),
            until === undefined ? undefined : lte(turnTraces.recordedAt, until)
          )
        )
        .orderBy(desc(turnTraces.sequence))
        .limit(limit)
        .pipe(Effect.map((rows) => rows.map(toStoredTrace).toReversed()));

    const sequencesForEvent = (eventId: string) =>
      database
        .select({ sequence: turnTraces.sequence })
        .from(turnTraces)
        .where(eq(turnTraces.eventId, eventId))
        .orderBy(asc(turnTraces.sequence))
        .pipe(Effect.map((rows) => rows.map((row) => row.sequence)));

    const readReplies = read.pipe(
      Effect.map((stored) =>
        stored.flatMap(({ trace, ...rest }) =>
          trace.task === "reply" ? [{ ...rest, trace }] : []
        )
      )
    );

    return {
      record,
      recordModelTurn,
      read,
      readForEvent,
      readSequence,
      readNewest,
      sequencesForEvent,
      readReplies,
    };
  });

export class TurnTraces extends Context.Service<
  TurnTraces,
  Effect.Success<ReturnType<typeof makeTurnTraces>>
>()("TurnTraces") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(TurnTraces, makeTurnTraces(ownerId));
}
