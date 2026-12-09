import { Context, Effect, Layer, Schema } from "effect";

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

export interface ScriptSnapshot {
  readonly today: string;
  readonly timeZone: string;
  readonly rows: SnapshotRows;
}

export interface ScriptRun {
  readonly script: string;
  readonly snapshot: ScriptSnapshot;
  readonly limits: ScriptLimits;
}

export interface ScriptSandbox {
  readonly loader: WorkerLoader;
  readonly sourceSnapshotOf: (rows: SnapshotRows) => unknown;
}

interface ScriptEntrypoint {
  readonly run: () => Promise<unknown>;
}

const entrypointModule = `import { WorkerEntrypoint } from "cloudflare:workers";
import run from "./script.js";

export default class ScriptEntrypoint extends WorkerEntrypoint {
  async run() {
    const { SNAPSHOT, TODAY, TIME_ZONE } = this.env;
    const api = Object.freeze({
      today: TODAY,
      timeZone: TIME_ZONE,
      trackers: () => SNAPSHOT.trackers(),
      entries: (trackerId, range) => SNAPSHOT.entries(trackerId, range),
      dayStates: (trackerId, range) => SNAPSHOT.dayStates(trackerId, range),
      notes: (filter) => SNAPSHOT.notes(filter),
      fileExtracts: (filter) => SNAPSHOT.fileExtracts(filter),
      journal: (filter) => SNAPSHOT.journal(filter),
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

const loadedEntrypoint = (
  sandbox: ScriptSandbox,
  { script, snapshot, limits }: ScriptRun
) =>
  sandbox.loader
    .load({
      compatibilityDate: scriptCompatibilityDate,
      mainModule: "entrypoint.js",
      modules: {
        "entrypoint.js": entrypointModule,
        "script.js": scriptModuleOf(script),
      },
      env: {
        SNAPSHOT: sandbox.sourceSnapshotOf(snapshot.rows),
        TODAY: snapshot.today,
        TIME_ZONE: snapshot.timeZone,
      },
      globalOutbound: null,
      limits: { cpuMs: limits.cpuMs, subRequests: limits.subRequests },
    })
    .getEntrypoint() as unknown as ScriptEntrypoint;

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
    try: () => loadedEntrypoint(sandbox, run).run(),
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
