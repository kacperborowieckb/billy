import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ScriptRunServices } from "../personal-agent/run-script-tool-of.ts";
import type { RecordSourceServices } from "./read-page-source.ts";

interface PageSourceParts extends Pick<
  RecordSourceServices,
  "ownerTimeZone" | "stores"
> {
  readonly scriptRuns: Pick<
    ScriptRunServices,
    "reachedCostLimitOf" | "recordRunUsage" | "runner"
  >;
  readonly behavior: BehaviorConfig;
}

export const pageSourceServicesOf = ({
  stores,
  ownerTimeZone,
  scriptRuns,
  behavior,
}: PageSourceParts): RecordSourceServices => ({
  stores,
  ownerTimeZone,
  runner: scriptRuns.runner,
  reachedCostLimit: scriptRuns.reachedCostLimitOf(behavior),
  recordRunUsage: scriptRuns.recordRunUsage,
  limits: behavior,
});
