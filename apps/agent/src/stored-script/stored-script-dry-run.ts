import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { Intent } from "../code-mode/script-runner.ts";
import type { TrustLevel } from "../notes/note.ts";
import {
  recordIdsOf,
  runStoredScriptOver,
} from "../trigger/condition-check.ts";
import type { ConditionInput } from "../trigger/condition-check.ts";
import { dryRunFailureOf, dryRunInputOf } from "../trigger/trigger-dry-run.ts";
import type { DryRunServices } from "../trigger/trigger-dry-run.ts";
import type { TriggerRead } from "../trigger/trigger-read.ts";
import type { TriggerSources } from "../trigger/trigger-sources.ts";
import { firstIntentOutside } from "./script-manifest.ts";
import type { ScriptManifest } from "./script-manifest.ts";

export interface StoredScriptDryRunServices extends DryRunServices {
  readonly behavior: DryRunServices["behavior"] &
    Pick<BehaviorConfig, "maxIntentsPerRun">;
}

export interface StoredScriptDryRun {
  readonly eventId: string;
  readonly script: string;
  readonly sources: TriggerSources;
  readonly read: TriggerRead | undefined;
  readonly manifest: ScriptManifest;
}

export type StoredScriptDryRunResult =
  | {
      readonly _tag: "Ran";
      readonly intents: number;
      readonly trustLevel: TrustLevel;
    }
  | { readonly _tag: "Failed"; readonly message: string };

const failedWith = (message: string): StoredScriptDryRunResult => ({
  _tag: "Failed",
  message,
});

const outsideManifestMessage = ({ tool, input }: Intent) =>
  `On the real data, the Script asked for ${tool} ${JSON.stringify(input)}, and tools does not allow it. Each Intent must be call_mcp_tool with a connection and tool from tools, and values inside its bounds.`;

interface ScriptOverInput {
  readonly eventId: string;
  readonly script: string;
  readonly manifest: ScriptManifest;
}

export const dryRunOverInput = Effect.fnUntraced(function* dryRunOverInput(
  services: StoredScriptDryRunServices,
  dryRun: ScriptOverInput,
  input: ConditionInput
) {
  yield* services.recordRunUsage(
    dryRun.eventId,
    services.behavior.scriptRunCostUsd
  );
  const result = yield* runStoredScriptOver(services.condition, {
    script: dryRun.script,
    input,
  });
  if (result._tag !== "Ran") {
    return failedWith(dryRunFailureOf(result));
  }
  const recordIds = recordIdsOf(result.frozen);
  yield* services.recordRunReads(recordIds, dryRun.eventId);
  yield* services.condition.stores.files.recordTextReadsOfRecords(
    recordIds,
    dryRun.eventId
  );
  const intents =
    "values" in result.outcome ? (result.outcome.intents ?? []) : [];
  if (intents.length > services.behavior.maxIntentsPerRun) {
    return failedWith(
      `On the real data, the Script asked for ${intents.length} changes, and one run may make at most ${services.behavior.maxIntentsPerRun}.`
    );
  }
  const outside = Option.fromNullishOr(
    firstIntentOutside(
      dryRun.manifest,
      { zone: yield* services.condition.timeZone, now: yield* DateTime.now },
      intents
    )
  );
  if (Option.isSome(outside)) {
    return failedWith(
      result.frozen.trustLevel === "owner"
        ? outsideManifestMessage(outside.value)
        : `On the real data, the Script asked for ${outside.value.tool} with values that tools does not allow.`
    );
  }
  return {
    _tag: "Ran",
    intents: intents.length,
    trustLevel: result.frozen.trustLevel,
  } satisfies StoredScriptDryRunResult;
});

export const storedScriptDryRunOf = Effect.fnUntraced(
  function* storedScriptDryRunOf(
    services: StoredScriptDryRunServices,
    dryRun: StoredScriptDryRun
  ) {
    const input = yield* dryRunInputOf(services, dryRun);
    if (input._tag === "Unread") {
      return failedWith(dryRunFailureOf(input));
    }
    return yield* dryRunOverInput(services, dryRun, input);
  }
);
