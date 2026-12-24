import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { HandedOutRecords } from "../code-mode/handed-out-records.ts";
import type { ScriptFailed } from "../code-mode/script-failure.ts";
import {
  scriptCompatibilityDate,
  scriptEntrypointModule,
} from "../code-mode/script-runner.ts";
import type {
  ScriptLimits,
  ScriptOutcome,
  ScriptRunner,
  ServiceReadResult,
} from "../code-mode/script-runner.ts";
import { freezeSources } from "../code-mode/script-sources.ts";
import type {
  FrozenSources,
  SnapshotStores,
} from "../code-mode/script-sources.ts";
import { leastTrusted } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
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

export interface FireInput {
  readonly _tag: "Fire";
  readonly match: TriggerMatch;
  readonly trustLevel: TrustLevel;
  readonly readUntrustedFileText: boolean;
}

export type ConditionInput =
  | { readonly _tag: "Records"; readonly sources: TriggerSources }
  | { readonly _tag: "Service"; readonly readResult: ServiceReadResult }
  | FireInput;

export interface Condition {
  readonly script: string;
  readonly input: ConditionInput;
  readonly stored?: {
    readonly triggerId: string;
    readonly forgetCount: number;
  };
}

export interface StoredScriptRun {
  readonly script: string;
  readonly input: ConditionInput;
  readonly stored?: {
    readonly stableIdPrefix: string;
    readonly forgetCount: number;
  };
}

export type ScriptRunResult =
  | {
      readonly _tag: "Ran";
      readonly frozen: FrozenSources;
      readonly outcome: ScriptOutcome;
      readonly handedOutRecordIds: readonly string[];
    }
  | {
      readonly _tag: "Failed";
      readonly frozen: FrozenSources;
      readonly failure: ScriptFailed;
      readonly handedOutRecordIds: readonly string[];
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
  ...rowIds.reminders,
];

const stableIdOf = (
  { stableIdPrefix, forgetCount }: NonNullable<StoredScriptRun["stored"]>,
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
  ).pipe(Effect.map((hash) => `${stableIdPrefix}:${hash}`));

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

const withFire = Effect.fnUntraced(function* withFire(
  frozen: FrozenSources,
  { match, trustLevel, readUntrustedFileText }: FireInput
) {
  return {
    ...frozen,
    trustLevel: leastTrusted([frozen.trustLevel, trustLevel]),
    readUntrustedFileText:
      frozen.readUntrustedFileText || readUntrustedFileText,
    snapshotHash: yield* sha256Hex(JSON.stringify(match)),
  } satisfies FrozenSources;
});

const frozenWithInput = (frozen: FrozenSources, input: ConditionInput) => {
  switch (input._tag) {
    case "Records": {
      return Effect.succeed(frozen);
    }
    case "Service": {
      return withServiceRead(frozen, input.readResult);
    }
    case "Fire": {
      return withFire(frozen, input);
    }
    default: {
      return input satisfies never;
    }
  }
};

export const runStoredScriptOver = Effect.fnUntraced(
  function* runStoredScriptOver(
    { stores, runner, limits, timeZone }: ConditionServices,
    { script, input, stored }: StoredScriptRun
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
      return read satisfies ScriptRunResult;
    }
    const readResult = input._tag === "Service" ? input.readResult : undefined;
    const fire = input._tag === "Fire" ? input.match : undefined;
    const frozen = yield* frozenWithInput(read.frozen, input);
    const scriptLimits = scriptLimitsOf(limits);
    const stableId =
      stored === undefined
        ? undefined
        : yield* stableIdOf(stored, script, scriptLimits);
    const handedOut = new HandedOutRecords();
    return yield* runner
      .run({
        handedOut,
        script,
        limits: scriptLimits,
        snapshot: {
          today: days.today,
          timeZone: DateTime.zoneToString(zone),
          rows: frozen.rows,
          ...(readResult === undefined ? {} : { readResult }),
          ...(fire === undefined ? {} : { fire }),
        },
        ...(stableId === undefined ? {} : { stableId }),
      })
      .pipe(
        Effect.match({
          onSuccess: (outcome): ScriptRunResult => ({
            _tag: "Ran",
            frozen,
            outcome,
            handedOutRecordIds: handedOut.ids(),
          }),
          onFailure: (failure): ScriptRunResult => ({
            _tag: "Failed",
            frozen,
            failure,
            handedOutRecordIds: handedOut.ids(),
          }),
        })
      );
  }
);

const conditionResultOf = (
  result: ScriptRunResult
): Effect.Effect<ConditionResult> =>
  result._tag === "Ran"
    ? matchesOf(result.outcome).pipe(
        Effect.match({
          onSuccess: (matches): ConditionResult => ({
            _tag: "Matched",
            frozen: result.frozen,
            matches,
          }),
          onFailure: (failure): ConditionResult => ({
            _tag: "Failed",
            frozen: result.frozen,
            failure,
          }),
        })
      )
    : Effect.succeed(result);

export const runCondition = (
  services: ConditionServices,
  { script, input, stored }: Condition
) =>
  runStoredScriptOver(services, {
    script,
    input,
    ...(stored === undefined
      ? {}
      : {
          stored: {
            stableIdPrefix: `trigger:${stored.triggerId}`,
            forgetCount: stored.forgetCount,
          },
        }),
  }).pipe(Effect.flatMap(conditionResultOf));
