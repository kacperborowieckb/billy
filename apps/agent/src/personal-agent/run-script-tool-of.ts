import { Effect } from "effect";
import type { Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { runScriptTool } from "../code-mode/run-script-tool.ts";
import { runScriptToolName } from "../code-mode/script-api.ts";
import { makeScriptAnswers } from "../code-mode/script-query-misses.ts";
import { makeScriptRunLog } from "../code-mode/script-run-trace.ts";
import type { ScriptRunner } from "../code-mode/script-runner.ts";
import type { WindowStatus } from "../cost-limit/cost-limit-status.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";

export interface ScriptRunServices {
  readonly runner: ScriptRunner["Service"];
  readonly reachedCostLimitOf: (
    behavior: BehaviorConfig
  ) => Effect.Effect<Option.Option<WindowStatus>>;
  readonly recordRunUsage: (
    eventId: string,
    costUsd: number
  ) => Effect.Effect<void>;
  readonly recordRunReads: (
    recordIds: readonly string[],
    eventId: string
  ) => Effect.Effect<void>;
}

export const runScriptToolOf = (
  eventId: string,
  {
    scriptRuns,
    routines,
    notes,
    files,
    journal,
    preferences,
    behavior,
    progress,
    redactor,
  }: Pick<
    OwnerMessageToolServices,
    | "behavior"
    | "preferences"
    | "progress"
    | "redactor"
    | "routines"
    | "notes"
    | "files"
    | "journal"
    | "scriptRuns"
  >
) => ({
  [runScriptToolName]: runScriptTool(
    {
      stores: { routines, notes, files, journal },
      runner: scriptRuns.runner,
      ownerTimeZone: ownerTimeZone(behavior).pipe(
        Effect.provideService(OwnerPreferences, preferences),
        Effect.orDie
      ),
      reachedCostLimit: scriptRuns.reachedCostLimitOf(behavior),
      recordRunUsage: scriptRuns.recordRunUsage,
      recordRunReads: scriptRuns.recordRunReads,
      limits: behavior,
      runLog: makeScriptRunLog(),
      answers: makeScriptAnswers(crypto.randomUUID()),
      progress,
      redactor,
    },
    eventId
  ),
});
