import { Schema } from "effect";

import { callClasses } from "../approval/call-class.ts";
import { ReviewRecordSchema } from "../auto-review/review-record.ts";
import {
  jobOrigins,
  jobStatuses,
} from "../background-job/background-job-values.ts";
import { ModelMessageSchema } from "../model-gateway/model-message-schema.ts";
import { ToolDefinitionSchema } from "../model-gateway/tool-definition-schema.ts";
import { TraceUsageSchema } from "../tracing/trace-usage.ts";
import { TracedValueSourcesSchema } from "../tracing/value-source-schema.ts";
import { wakeSubjectKinds } from "../wake-reason/wake-reason-values.ts";
import {
  gateDecisions,
  labOutcomes,
  messageSections,
  ownerResults,
  partMarks,
} from "./lab-values.ts";

export const LabRunSchema = Schema.Struct({
  id: Schema.String,
  recordedAt: Schema.String,
  eventId: Schema.NullOr(Schema.String),
  kind: Schema.String,
  outcome: Schema.Literals(labOutcomes),
  reason: Schema.NullOr(Schema.String),
  tools: Schema.Array(Schema.String),
  modelSteps: Schema.Int,
  costUsd: Schema.NullOr(Schema.Number),
});

export type LabRun = typeof LabRunSchema.Type;

export const LabRunListSchema = Schema.Struct({
  runs: Schema.Array(LabRunSchema),
  hasOlder: Schema.Boolean,
});

export type LabRunList = typeof LabRunListSchema.Type;

export const LabFeedbackListSchema = Schema.Struct({
  feedback: Schema.Array(
    Schema.Struct({
      feedbackId: Schema.String,
      sentAt: Schema.String,
      words: Schema.NullOr(Schema.String),
      runs: Schema.Array(LabRunSchema),
    })
  ),
});

export type LabFeedbackList = typeof LabFeedbackListSchema.Type;

const partFieldsOf = <Content extends Schema.Top>(content: Content) => ({
  content: Schema.NullOr(content),
  marks: Schema.Array(Schema.Literals(partMarks)),
});

export const MomentSchema = Schema.Struct({
  step: Schema.Int,
  modelId: Schema.String,
  reasoningEffort: Schema.NullOr(Schema.String),
  maxOutputTokens: Schema.optionalKey(Schema.Number),
  messagesReadOnce: Schema.optionalKey(Schema.Literal(true)),
  system: Schema.Struct(partFieldsOf(Schema.String)),
  toolDefinitions: Schema.Struct(
    partFieldsOf(Schema.Array(ToolDefinitionSchema))
  ),
  messages: Schema.Array(
    Schema.Struct({
      section: Schema.Literals(messageSections),
      ...partFieldsOf(Schema.Array(ModelMessageSchema)),
    })
  ),
});

export type Moment = typeof MomentSchema.Type;

const RunRequestSchema = Schema.Union([
  Schema.Struct({ state: Schema.Literal("kept"), moment: MomentSchema }),
  Schema.Struct({ state: Schema.Literal("not_kept") }),
  Schema.Struct({ state: Schema.Literal("in_helper_calls") }),
  Schema.Struct({ state: Schema.Literal("no_model_call") }),
]);

export type RunRequest = typeof RunRequestSchema.Type;

const LabToolCallSchema = Schema.Struct({
  callId: Schema.String,
  name: Schema.String,
  input: Schema.String,
  output: Schema.String,
  failed: Schema.Boolean,
  gate: Schema.Struct({
    decision: Schema.Literals(gateDecisions),
    reason: Schema.String,
    callClass: Schema.NullOr(Schema.Literals(callClasses)),
    valueSources: TracedValueSourcesSchema,
  }),
  review: Schema.NullOr(ReviewRecordSchema),
  scriptRun: Schema.NullOr(Schema.String),
});

export type LabToolCall = typeof LabToolCallSchema.Type;

const LabStepSchema = Schema.Struct({
  step: Schema.Int,
  response: Schema.Struct(partFieldsOf(Schema.Array(ModelMessageSchema))),
  usage: TraceUsageSchema,
  toolCalls: Schema.Array(LabToolCallSchema),
});

export type LabStep = typeof LabStepSchema.Type;

const LabRunLinkSchema = Schema.Struct({
  id: Schema.String,
  recordedAt: Schema.String,
  name: Schema.String,
});

export type LabRunLink = typeof LabRunLinkSchema.Type;

const LabJobSchema = Schema.Struct({
  jobId: Schema.String,
  origin: Schema.Literals(jobOrigins),
  status: Schema.Literals(jobStatuses),
  startedBy: Schema.Array(LabRunLinkSchema),
  runs: Schema.Array(LabRunLinkSchema),
});

export type LabJob = typeof LabJobSchema.Type;

const FactSchema = Schema.Struct({ name: Schema.String, value: Schema.String });

export type Fact = typeof FactSchema.Type;

export const OpenedLabRunSchema = Schema.Struct({
  run: LabRunSchema,
  startedBy: Schema.String,
  wakes: Schema.Array(
    Schema.Struct({
      subjectKind: Schema.Literals(wakeSubjectKinds),
      subjectId: Schema.String,
      reason: Schema.String,
    })
  ),
  jobs: Schema.Array(LabJobSchema),
  sameEvent: Schema.Array(LabRunLinkSchema),
  request: RunRequestSchema,
  steps: Schema.Array(LabStepSchema),
  usage: Schema.NullOr(TraceUsageSchema),
  modelLatencyMillis: Schema.NullOr(Schema.Number),
  modelText: Schema.NullOr(Schema.String),
  error: Schema.NullOr(Schema.String),
  ownerGot: Schema.Struct({
    result: Schema.Literals(ownerResults),
    text: Schema.NullOr(Schema.String),
    emoji: Schema.NullOr(Schema.String),
  }),
  details: Schema.Array(FactSchema),
  journal: Schema.Array(
    Schema.Struct({
      recordedAt: Schema.String,
      kind: Schema.String,
      fields: Schema.String,
    })
  ),
});

export type OpenedLabRun = typeof OpenedLabRunSchema.Type;
