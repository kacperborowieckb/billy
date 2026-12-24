import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ScriptRunServices } from "../personal-agent/run-script-tool-of.ts";
import type { PageSourceServices } from "./read-page-source.ts";

interface PageSourceParts extends Pick<
  PageSourceServices,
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
}: PageSourceParts): PageSourceServices => ({
  stores,
  ownerTimeZone,
  runner: scriptRuns.runner,
  reachedCostLimit: scriptRuns.reachedCostLimitOf(behavior),
  recordRunUsage: scriptRuns.recordRunUsage,
  limits: behavior,
});
