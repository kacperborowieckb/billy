import { Effect } from "effect";

import { defaultScriptLimits, runScript } from "./script-sandbox.ts";
import type {
  ScriptFailure,
  ScriptLimits,
  ScriptOutcome,
} from "./script-sandbox.ts";
import { frozenTrackerEntries } from "./tracker-snapshot.ts";

export type ScriptSpikeReport =
  | {
      readonly _tag: "Completed";
      readonly outcome: ScriptOutcome;
      readonly snapshotEntries: number;
      readonly snapshotMillis: number;
      readonly runMillis: number;
    }
  | {
      readonly _tag: "Failed";
      readonly failure: ScriptFailure;
      readonly message: string;
      readonly snapshotEntries: number;
      readonly runMillis: number;
    };

export interface ScriptSpikeHost {
  readonly loader: WorkerLoader;
  readonly sql: SqlStorage;
  readonly exports: Cloudflare.Exports;
}

export const spikeHostOf = (
  env: { readonly SCRIPT_LOADER: WorkerLoader },
  ctx: DurableObjectState
): ScriptSpikeHost => ({
  loader: env.SCRIPT_LOADER,
  sql: ctx.storage.sql,
  exports: ctx.exports as unknown as Cloudflare.Exports,
});

export const runScriptSpike = (
  host: ScriptSpikeHost,
  code: string,
  limits: Partial<ScriptLimits> = {}
): Promise<ScriptSpikeReport> => {
  const snapshotStarted = performance.now();
  const entries = frozenTrackerEntries(host.sql);
  const trackers = host.exports.TrackerSnapshot({
    props: { snapshotId: crypto.randomUUID(), entries },
  });
  const snapshotMillis = performance.now() - snapshotStarted;
  const runStarted = performance.now();
  return Effect.runPromise(
    runScript({
      loader: host.loader,
      code,
      bindings: { trackers },
      limits: { ...defaultScriptLimits, ...limits },
    }).pipe(
      Effect.map((outcome): ScriptSpikeReport => ({
        _tag: "Completed",
        outcome,
        snapshotEntries: entries.length,
        snapshotMillis,
        runMillis: performance.now() - runStarted,
      })),
      Effect.catchTag("ScriptFailed", ({ failure, message }) =>
        Effect.succeed<ScriptSpikeReport>({
          _tag: "Failed",
          failure,
          message,
          snapshotEntries: entries.length,
          runMillis: performance.now() - runStarted,
        })
      )
    )
  );
};
