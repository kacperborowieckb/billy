import type { Effect } from "effect";

import type { RiskClass } from "../approval/risk-class.ts";
import type { DenyCode } from "../tracing/friction-values.ts";

export interface DeniedRun {
  readonly toolCallId: string;
  readonly input: unknown;
  readonly riskClass: RiskClass;
  readonly code: DenyCode;
}

export type DeniedRunObserver = (run: DeniedRun) => Effect.Effect<void>;
