import { desc, eq, lte } from "drizzle-orm";
import { Cause, DateTime, Effect, Layer, Option, Schema } from "effect";

import { storedContactDetailMask } from "../contact-details/contact-detail-mask.ts";
import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import { forgottenText } from "../forget/forget-stub.ts";
import {
  ModelCallKeeper,
  modelCallEnds,
} from "../model-gateway/model-call-keeper.ts";
import type { SentModelCall } from "../model-gateway/model-call-keeper.ts";
import { ModelMessageSchema } from "../model-gateway/model-message-schema.ts";
import { ReasoningEffortSchema } from "../model-gateway/model-provider.ts";
import type { ModelStep } from "../model-gateway/model-step.ts";
import { sentLimitsOf } from "../model-gateway/sent-limits.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { traceUsageOf } from "../personal-agent/turn-record.ts";
import { withChangedText } from "../schema-text.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { wroteForgottenSince } from "./forgotten-since.ts";
import { withFilesLeftOut } from "./left-out-files.ts";
import { tracedMessageOf, tracedToolCallOf } from "./outside-read-traces.ts";
import { removedFromTrace } from "./read-tool-trace.ts";
import { Redactor } from "./redactor.ts";
import { withoutCallCopies } from "./step-response.ts";
import { maskedPartOf, storePartVersion } from "./trace-request-parts.ts";
import { modelCallTraces } from "./trace-storage-schema.ts";
import { TraceUsageSchema } from "./trace-usage.ts";
import { encodeToolDefinitions, messagesHashOf } from "./traced-request.ts";

const ModelCallRecordSchema = Schema.Struct({
  modelId: Schema.String,
  reasoningEffort: ReasoningEffortSchema,
  maxOutputTokens: Schema.optionalKey(Schema.Number),
  messagesReadOnce: Schema.optionalKey(Schema.Literal(true)),
  latencyMillis: Schema.Number,
  end: Schema.Literals(modelCallEnds),
  failureKind: Schema.NullOr(Schema.String),
  messagesHash: Schema.String,
  steps: Schema.Array(
    Schema.Struct({
      responseHash: Schema.String,
      usage: TraceUsageSchema,
    })
  ),
});

const ModelCallContentSchema = Schema.Struct({
  messages: Schema.Array(ModelMessageSchema),
  steps: Schema.Array(
    Schema.Struct({
      response: Schema.Array(ModelMessageSchema),
      toolCalls: Schema.Array(
        Schema.Struct({
          callId: Schema.String,
          name: Schema.String,
          input: Schema.String,
          output: Schema.String,
          failed: Schema.Boolean,
        })
      ),
    })
  ),
});

type ModelCallContent = typeof ModelCallContentSchema.Type;

const RecordJsonSchema = Schema.fromJsonString(ModelCallRecordSchema);
const ContentJsonSchema = Schema.fromJsonString(ModelCallContentSchema);

const encodeRecord = Schema.encodeSync(RecordJsonSchema);
const encodeContent = Schema.encodeSync(ContentJsonSchema);
const decodeRecord = Schema.decodeUnknownSync(RecordJsonSchema);
const decodeContent = Schema.decodeUnknownOption(ContentJsonSchema);

type Database = AgentStorage["Service"]["database"];

const responseWithoutFiles = ({ responseMessages }: ModelStep) =>
  withFilesLeftOut(responseMessages);

const recordOf = Effect.fnUntraced(function* recordOf(call: SentModelCall) {
  return {
    modelId: call.modelId,
    reasoningEffort: call.reasoningEffort,
    ...sentLimitsOf(call),
    latencyMillis: call.endedAtMillis - call.startedAtMillis,
    end: call.end,
    failureKind: call.failureKind ?? null,
    messagesHash: yield* messagesHashOf(yield* withFilesLeftOut(call.messages)),
    steps: yield* Effect.forEach(
      call.steps,
      Effect.fnUntraced(function* recordOfStep(step) {
        return {
          responseHash: yield* messagesHashOf(
            yield* responseWithoutFiles(step)
          ),
          usage: traceUsageOf(step.usage),
        };
      })
    ),
  } satisfies typeof ModelCallRecordSchema.Type;
});

const maskedContentOf = (
  content: ModelCallContent,
  mask: TextMask | undefined
) =>
  mask === undefined
    ? content
    : (withChangedText(
        ModelCallContentSchema.ast,
        content,
        mask
      ) as ModelCallContent);

const contentOf = Effect.fnUntraced(function* contentOf(
  { messages, tracedForm, steps }: SentModelCall,
  redactor: Redactor["Service"],
  mask: TextMask | undefined
) {
  const responseOf = tracedForm?.responseOf ?? tracedMessageOf;
  const content: ModelCallContent = {
    messages: (yield* withFilesLeftOut(tracedForm?.messages ?? messages)).map(
      (message) => redactor.redactMessage(tracedMessageOf(message))
    ),
    steps: yield* Effect.forEach(
      steps,
      Effect.fnUntraced(function* contentOfStep(step) {
        const toolCalls = step.toolCalls.map((called) => {
          const call =
            tracedForm === undefined
              ? tracedToolCallOf(called)
              : {
                  ...called,
                  input: removedFromTrace,
                  output: removedFromTrace,
                };
          return {
            ...call,
            input: redactor.redact(call.input),
            output: redactor.redact(call.output),
          };
        });
        const response = (yield* responseWithoutFiles(step)).map((message) =>
          redactor.redactMessage(responseOf(message))
        );
        return { toolCalls, response: withoutCallCopies(response, toolCalls) };
      })
    ),
  };
  return maskedContentOf(content, mask);
});

const storeModelCall = Effect.fnUntraced(function* storeModelCall(
  call: SentModelCall,
  database: Database,
  redactor: Redactor["Service"]
) {
  const mask = yield* storedContactDetailMask(database);
  const toolDefinitions = encodeToolDefinitions(call.toolDefinitions);
  const systemPart = {
    kind: "system" as const,
    task: call.task,
    hash: yield* sha256Hex(call.system),
    content: redactor.redact(call.system),
  };
  const toolsPart = {
    kind: "tool_definitions" as const,
    task: call.task,
    hash: yield* sha256Hex(toolDefinitions),
    content: redactor.redact(toolDefinitions),
  };
  const record = encodeRecord(yield* recordOf(call));
  const content = encodeContent(yield* contentOf(call, redactor, mask));
  const recordedAt = DateTime.formatIso(yield* DateTime.now);
  yield* database.transaction(() =>
    Effect.gen(function* storeModelCallEffect() {
      const removedByForget = yield* wroteForgottenSince(
        database,
        call.startedAtMillis
      );
      yield* Effect.forEach([systemPart, toolsPart], (part) =>
        storePartVersion(database, maskedPartOf(part, mask), recordedAt)
      );
      yield* database.insert(modelCallTraces).values({
        recordedAt,
        eventId: call.eventId ?? null,
        task: call.task,
        systemHash: systemPart.hash,
        toolDefinitionsHash: toolsPart.hash,
        record,
        content: removedByForget ? forgottenText : content,
        removedByForget,
      });
    })
  );
});

const failureNameOf = (cause: Cause.Cause<unknown>) =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => "defect",
    onSome: (error) =>
      typeof error === "object" && error !== null && "_tag" in error
        ? String(error._tag)
        : "unknown",
  });

export const modelCallKeeperLayer = Layer.effect(
  ModelCallKeeper,
  Effect.gen(function* modelCallKeeperEffect() {
    const { database } = yield* AgentStorage;
    const redactor = yield* Redactor;
    return (call) =>
      storeModelCall(call, database, redactor).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("A helper model call left no Trace", {
            task: call.task,
            failure: failureNameOf(cause),
          })
        )
      );
  })
);

const toStoredCall = (row: typeof modelCallTraces.$inferSelect) => ({
  ...row,
  record: decodeRecord(row.record),
  content: row.removedByForget
    ? Option.none<ModelCallContent>()
    : decodeContent(row.content),
});

export type StoredModelCall = ReturnType<typeof toStoredCall>;

export const newestModelCalls = Effect.fnUntraced(function* newestModelCalls(
  until: string | undefined,
  limit: number
) {
  const { database } = yield* AgentStorage;
  const rows = yield* database
    .select()
    .from(modelCallTraces)
    .where(
      until === undefined ? undefined : lte(modelCallTraces.recordedAt, until)
    )
    .orderBy(desc(modelCallTraces.sequence))
    .limit(limit);
  return rows.map(toStoredCall);
});

export const modelCallOfSequence = Effect.fnUntraced(
  function* modelCallOfSequence(sequence: number) {
    const { database } = yield* AgentStorage;
    const rows = yield* database
      .select()
      .from(modelCallTraces)
      .where(eq(modelCallTraces.sequence, sequence));
    return rows.map(toStoredCall).at(0);
  }
);
