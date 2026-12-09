import { Schema } from "effect";

import { trustLevels } from "../personal-agent/storage-values.ts";
import { scriptFailureKinds } from "./script-failure.ts";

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
  }),
  rowIds: Schema.Struct({
    trackers: Schema.Array(Schema.String),
    entries: Schema.Array(Schema.String),
    notes: Schema.Array(Schema.String),
    files: Schema.Array(Schema.String),
    journal: Schema.Array(Schema.Number),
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
