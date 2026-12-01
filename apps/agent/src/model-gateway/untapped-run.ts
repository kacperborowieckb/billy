import { Effect } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import type { RiskClass } from "../approval/risk-class.ts";
import { untappedPathOf } from "../approval/tool-gate.ts";
import type { GateDecision, UntappedPath } from "../approval/tool-gate.ts";

export interface UntappedRun {
  readonly toolCallId: string;
  readonly input: unknown;
  readonly riskClass: RiskClass;
  readonly path: UntappedPath;
}

export type UntappedRunObserver = (run: UntappedRun) => Effect.Effect<void>;

interface RunReport<Output> {
  readonly decision: GateDecision;
  readonly call: Omit<UntappedRun, "path">;
  readonly ranWithoutTap: UntappedRunObserver | undefined;
  readonly approvedRunOutcomeOf:
    | ((output: Output) => ApprovalRunOutcome)
    | undefined;
}

export const reportingUntappedRun =
  <Output>({
    decision,
    call,
    ranWithoutTap,
    approvedRunOutcomeOf,
  }: RunReport<Output>) =>
  <Failure>(
    run: Effect.Effect<Output, Failure>
  ): Effect.Effect<Output, Failure> => {
    const path = untappedPathOf(decision);
    if (ranWithoutTap === undefined || path === undefined) {
      return run;
    }
    return run.pipe(
      Effect.tap((output) =>
        approvedRunOutcomeOf === undefined ||
        approvedRunOutcomeOf(output).result === "executed"
          ? ranWithoutTap({ ...call, path })
          : Effect.void
      )
    );
  };
