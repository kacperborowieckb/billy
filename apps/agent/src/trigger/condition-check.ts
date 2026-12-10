import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ScriptFailed } from "../code-mode/script-failure.ts";
import {
  scriptCompatibilityDate,
  scriptEntrypointModule,
} from "../code-mode/script-runner.ts";
import type {
  ScriptLimits,
  ScriptRunner,
  ServiceReadResult,
} from "../code-mode/script-runner.ts";
import { freezeSources } from "../code-mode/script-sources.ts";
import type {
  FrozenSources,
  SnapshotStores,
} from "../code-mode/script-sources.ts";
import { localPeriodOf } from "../routine/routine-period.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { matchesOf } from "./trigger-matches.ts";
import type { TriggerMatch } from "./trigger-matches.ts";
import { scriptSourcesOf } from "./trigger-sources.ts";
import type { TriggerSources } from "./trigger-sources.ts";

export type ConditionLimits = Pick<
  BehaviorConfig,
  | "scriptCpuMillis"
  | "scriptReadCalls"
  | "scriptWallMillis"
  | "scriptResultMaxBytes"
  | "scriptSnapshotMaxRows"
>;

export interface ConditionServices {
  readonly stores: SnapshotStores;
  readonly runner: ScriptRunner["Service"];
  readonly limits: ConditionLimits;
  readonly timeZone: Effect.Effect<Option.Option<DateTime.TimeZone>>;
}

export type ConditionInput =
  | { readonly _tag: "Records"; readonly sources: TriggerSources }
  | { readonly _tag: "Service"; readonly readResult: ServiceReadResult };

export interface Condition {
  readonly script: string;
  readonly input: ConditionInput;
  readonly stored?: {
    readonly triggerId: string;
    readonly forgetCount: number;
  };
}

export type ConditionResult =
  | {
      readonly _tag: "Matched";
      readonly frozen: FrozenSources;
      readonly matches: readonly TriggerMatch[];
    }
  | {
      readonly _tag: "Failed";
      readonly frozen: FrozenSources;
      readonly failure: ScriptFailed;
    }
  | {
      readonly _tag: "UnknownTrackers";
      readonly trackerIds: readonly string[];
    }
  | {
      readonly _tag: "TooManyRows";
      readonly rows: number;
      readonly limit: number;
    };

const scriptLimitsOf = (limits: ConditionLimits): ScriptLimits => ({
  cpuMs: limits.scriptCpuMillis,
  subRequests: limits.scriptReadCalls,
  wallMillis: limits.scriptWallMillis,
  resultMaxBytes: limits.scriptResultMaxBytes,
});

export const recordIdsOf = ({ rowIds }: FrozenSources) => [
  ...rowIds.trackers,
  ...rowIds.entries,
  ...rowIds.notes,
  ...rowIds.files,
];

const stableIdOf = (
  { triggerId, forgetCount }: NonNullable<Condition["stored"]>,
  script: string,
  limits: ScriptLimits
) =>
  sha256Hex(
    JSON.stringify([
      scriptCompatibilityDate,
      scriptEntrypointModule,
      limits,
      script,
      forgetCount,
    ])
  ).pipe(Effect.map((hash) => `trigger:${triggerId}:${hash}`));

const withServiceRead = Effect.fnUntraced(function* withServiceRead(
  frozen: FrozenSources,
  { text }: ServiceReadResult
) {
  return {
    ...frozen,
    trustLevel: "untrusted",
    snapshotHash: yield* sha256Hex(text),
  } satisfies FrozenSources;
});

export const runCondition = Effect.fnUntraced(function* runCondition(
  { stores, runner, limits, timeZone }: ConditionServices,
  { script, input, stored }: Condition
) {
  const zone = Option.getOrElse(yield* timeZone, (): DateTime.TimeZone =>
    DateTime.zoneMakeOffset(0)
  );
  const days = {
    today: localPeriodOf(yield* DateTime.now, zone),
    timeZone: zone,
  };
  const read = yield* freezeSources(stores, {
    sources: scriptSourcesOf(input._tag === "Records" ? input.sources : {}),
    days,
    maxRows: limits.scriptSnapshotMaxRows,
  });
  if (read._tag !== "Frozen") {
    return read satisfies ConditionResult;
  }
  const readResult = input._tag === "Service" ? input.readResult : undefined;
  const frozen =
    readResult === undefined
      ? read.frozen
      : yield* withServiceRead(read.frozen, readResult);
  const scriptLimits = scriptLimitsOf(limits);
  const stableId =
    stored === undefined
      ? undefined
      : yield* stableIdOf(stored, script, scriptLimits);
  return yield* runner
    .run({
      script,
      limits: scriptLimits,
      snapshot: {
        today: days.today,
        timeZone: DateTime.zoneToString(zone),
        rows: frozen.rows,
        ...(readResult === undefined ? {} : { readResult }),
      },
      ...(stableId === undefined ? {} : { stableId }),
    })
    .pipe(
      Effect.flatMap(matchesOf),
      Effect.match({
        onSuccess: (matches): ConditionResult => ({
          _tag: "Matched",
          frozen,
          matches,
        }),
        onFailure: (failure): ConditionResult => ({
          _tag: "Failed",
          frozen,
          failure,
        }),
      })
    );
});
