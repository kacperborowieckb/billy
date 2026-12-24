import { Schema } from "effect";

import {
  scriptReadFailureKinds,
  scriptReadRefusals,
  scriptReadStatuses,
} from "../model-gateway/script-read.ts";
import { trustLevels } from "../personal-agent/storage-values.ts";
import { scriptFailureKinds } from "./script-failure.ts";

export const intentOutcomes = [
  "ran",
  "waits_for_owner",
  "refused",
  "failed",
] as const;

export type IntentOutcome = (typeof intentOutcomes)[number];

export const IntentTraceSchema = Schema.Struct({
  callId: Schema.String,
  tool: Schema.String,
  input: Schema.String,
  outcome: Schema.Literals(intentOutcomes),
  reason: Schema.NullOr(Schema.String),
  pendingApprovalId: Schema.NullOr(Schema.String),
});

export type IntentTrace = typeof IntentTraceSchema.Type;

export const ScriptReadTraceSchema = Schema.Struct({
  callId: Schema.String,
  tool: Schema.String,
  destination: Schema.NullOr(Schema.String),
  storedInput: Schema.NullOr(Schema.String),
  decision: Schema.NullOr(Schema.String),
  status: Schema.Literals(scriptReadStatuses),
  reason: Schema.NullOr(
    Schema.Literals([...scriptReadRefusals, ...scriptReadFailureKinds])
  ),
  size: Schema.NullOr(Schema.Number),
  resultHash: Schema.NullOr(Schema.String),
});

export type ScriptReadTrace = typeof ScriptReadTraceSchema.Type;

export const ScriptRunTraceSchema = Schema.Struct({
  script: Schema.String,
  sources: Schema.Struct({
    trackerIds: Schema.Array(Schema.String),
    drafts: Schema.Boolean,
    notes: Schema.Boolean,
    fileExtracts: Schema.Boolean,
    journal: Schema.NullOr(
      Schema.Struct({
        from: Schema.NullOr(Schema.String),
        to: Schema.NullOr(Schema.String),
      })
    ),
    reminders: Schema.optionalKey(Schema.Boolean),
  }),
  rowIds: Schema.Struct({
    trackers: Schema.Array(Schema.String),
    entries: Schema.Array(Schema.String),
    notes: Schema.Array(Schema.String),
    files: Schema.Array(Schema.String),
    journal: Schema.Array(Schema.Number),
    reminders: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
  rowCount: Schema.Number,
  snapshotHash: Schema.String,
  outcome: Schema.NullOr(Schema.String),
  failureKind: Schema.NullOr(Schema.Literals(scriptFailureKinds)),
  failureMessage: Schema.NullOr(Schema.String),
  limits: Schema.Struct({
    cpuMs: Schema.Number,
    subRequests: Schema.Number,
    wallMillis: Schema.Number,
    resultMaxBytes: Schema.Number,
  }),
  trustLevel: Schema.Literals(trustLevels),
  runMillis: Schema.Number,
  intents: Schema.optionalKey(Schema.Array(IntentTraceSchema)),
  reads: Schema.optionalKey(Schema.Array(ScriptReadTraceSchema)),
});

export type ScriptRunTrace = typeof ScriptRunTraceSchema.Type;

export interface ScriptRunLog {
  readonly record: (toolCallId: string, run: ScriptRunTrace) => void;
  readonly runOf: (toolCallId: string) => ScriptRunTrace | undefined;
  readonly runCount: () => number;
}

export const makeScriptRunLog = (): ScriptRunLog => {
  const runs = new Map<string, ScriptRunTrace>();
  return {
    record: (toolCallId, run) => {
      runs.set(toolCallId, run);
    },
    runOf: (toolCallId) => runs.get(toolCallId),
    runCount: () => runs.size,
  };
};
