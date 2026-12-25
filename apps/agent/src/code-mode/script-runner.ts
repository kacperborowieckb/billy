import { Context, Effect, Layer, Schema } from "effect";

import type { ScriptReadResult } from "../model-gateway/script-read.ts";
import { weekEndOf } from "../routine/routine-period.ts";
import type { HandedOutRecords } from "./handed-out-records.ts";
import { NoDataSchema } from "./no-data.ts";
import { failureKindOfMessage, ScriptFailed } from "./script-failure.ts";
import type { SnapshotRows } from "./source-snapshot.ts";

export const scriptCompatibilityDate = "2026-11-13";

export const IntentSchema = Schema.Struct({
  tool: Schema.String,
  input: Schema.Json,
});

export type Intent = typeof IntentSchema.Type;

export const ScriptOutcomeSchema = Schema.Union([
  Schema.Struct({
    values: Schema.Json,
    intents: Schema.optionalKey(Schema.Array(IntentSchema)),
  }),
  Schema.Struct({ noData: NoDataSchema }),
]);

export type ScriptOutcome = typeof ScriptOutcomeSchema.Type;

export interface ScriptLimits {
  readonly cpuMs: number;
  readonly subRequests: number;
  readonly wallMillis: number;
  readonly resultMaxBytes: number;
}

export const maxReadResultCharacters = 500_000;

export interface ServiceReadResult {
  readonly text: string;
  readonly data: unknown;
}

export interface FiredMatch {
  readonly key: string;
  readonly values: Readonly<Record<string, string | number | boolean | null>>;
}

export interface ScriptSnapshot {
  readonly today: string;
  readonly timeZone: string;
  readonly rows: SnapshotRows;
  readonly readResult?: ServiceReadResult;
  readonly fire?: FiredMatch;
}

export interface ScriptReads {
  readonly call: (tool: string, input: unknown) => Promise<ScriptReadResult>;
}

export interface ScriptRun {
  readonly script: string;
  readonly snapshot: ScriptSnapshot;
  readonly limits: ScriptLimits;
  readonly stableId?: string;
  readonly reads?: ScriptReads;
  readonly handedOut: HandedOutRecords;
}

export interface ScriptSandbox {
  readonly loader: WorkerLoader;
  readonly sourceSnapshotOf: (
    rows: SnapshotRows,
    handedOut: HandedOutRecords
  ) => unknown;
  readonly readTargetOf: (reads: ScriptReads) => unknown;
}

interface ScriptCallData {
  readonly sourceSnapshot: unknown;
  readonly today: string;
  readonly sunday: string;
  readonly timeZone: string;
  readonly readResult?: ServiceReadResult | undefined;
  readonly fire?: FiredMatch | undefined;
  readonly reads?: unknown;
}

interface ScriptEntrypoint {
  readonly run: (data: ScriptCallData) => Promise<unknown>;
}

export const scriptEntrypointModule = `import { WorkerEntrypoint } from "cloudflare:workers";
import run from "./script.js";

export default class ScriptEntrypoint extends WorkerEntrypoint {
  async run({ sourceSnapshot, today, sunday, timeZone, readResult, fire, reads }) {
    const api = Object.freeze({
      today,
      sunday,
      timeZone,
      readResult,
      fire,
      call: (tool, input) =>
        reads === undefined
          ? Promise.resolve({ status: "refused", reason: "not_in_turn" })
          : reads.call(tool, input),
      trackers: () => sourceSnapshot.trackers(),
      entries: (trackerId, range) => sourceSnapshot.entries(trackerId, range),
      dayStates: (trackerId, range) => sourceSnapshot.dayStates(trackerId, range),
      notes: (filter) => sourceSnapshot.notes(filter),
      fileExtracts: (filter) => sourceSnapshot.fileExtracts(filter),
      journal: (filter) => sourceSnapshot.journal(filter),
      reminders: (filter) => sourceSnapshot.reminders(filter),
    });
    return await run(api);
  }
}
`;

const scriptModuleOf = (script: string) => `${script}\nexport default run;\n`;

const messageOf = (cause: unknown) =>
  cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);

const failedWith = (cause: unknown) => {
  const message = messageOf(cause);
  return new ScriptFailed({ kind: failureKindOfMessage(message), message });
};

const workerCodeOf = ({
  script,
  limits,
}: ScriptRun): WorkerLoaderWorkerCode => ({
  compatibilityDate: scriptCompatibilityDate,
  mainModule: "entrypoint.js",
  modules: {
    "entrypoint.js": scriptEntrypointModule,
    "script.js": scriptModuleOf(script),
  },
  globalOutbound: null,
  limits: { cpuMs: limits.cpuMs, subRequests: limits.subRequests },
});

const workerOf = ({ loader }: ScriptSandbox, run: ScriptRun) =>
  run.stableId === undefined
    ? loader.load(workerCodeOf(run))
    : loader.get(run.stableId, () => workerCodeOf(run));

const callScript = (sandbox: ScriptSandbox, run: ScriptRun) => {
  const entrypoint = workerOf(
    sandbox,
    run
  ).getEntrypoint() as unknown as ScriptEntrypoint;
  const { rows, today, timeZone, readResult, fire } = run.snapshot;
  return entrypoint.run({
    sourceSnapshot: sandbox.sourceSnapshotOf(rows, run.handedOut),
    today,
    sunday: weekEndOf(today),
    timeZone,
    readResult,
    fire,
    reads:
      run.reads === undefined ? undefined : sandbox.readTargetOf(run.reads),
  });
};

const timedOut = (wallMillis: number) =>
  new ScriptFailed({
    kind: "timed_out",
    message: `The Script ran longer than ${wallMillis} ms.`,
  });

const invalidOutcome = (message: string) =>
  new ScriptFailed({ kind: "invalid_outcome", message });

const encodedBytesOf = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value) ?? "").length;

const decodedOutcome = (output: unknown, resultMaxBytes: number) =>
  Schema.decodeUnknownEffect(ScriptOutcomeSchema, {
    onExcessProperty: "error",
  })(output).pipe(
    Effect.mapError((issue) =>
      invalidOutcome(
        `The Script must return either { values } with JSON values or { noData: { kind, trackerIds } }: ${String(issue)}`
      )
    ),
    Effect.filterOrFail(
      (outcome) => encodedBytesOf(outcome) <= resultMaxBytes,
      (outcome) =>
        invalidOutcome(
          `The outcome is ${encodedBytesOf(outcome)} bytes, and the limit is ${resultMaxBytes} bytes. Return fewer values.`
        )
    )
  );

const runIn = (sandbox: ScriptSandbox) => (run: ScriptRun) =>
  Effect.tryPromise({
    try: () => callScript(sandbox, run),
    catch: failedWith,
  }).pipe(
    Effect.timeoutOrElse({
      duration: `${run.limits.wallMillis} millis`,
      orElse: () => Effect.fail(timedOut(run.limits.wallMillis)),
    }),
    Effect.flatMap((output) =>
      decodedOutcome(output, run.limits.resultMaxBytes)
    )
  );

export class ScriptRunner extends Context.Service<
  ScriptRunner,
  {
    readonly run: (
      run: ScriptRun
    ) => Effect.Effect<ScriptOutcome, ScriptFailed>;
  }
>()("CodeMode/ScriptRunner") {
  static readonly layer = (sandbox: () => ScriptSandbox) =>
    Layer.sync(ScriptRunner, () => ({ run: runIn(sandbox()) }));
}
