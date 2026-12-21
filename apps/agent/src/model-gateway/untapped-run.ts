import { Effect } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import type { CallClass } from "../approval/call-class.ts";
import type { GateDecision } from "../approval/tool-gate.ts";
import { untappedPathOf } from "../approval/untapped-path.ts";
import type { UntappedPath } from "../approval/untapped-path.ts";

export interface UntappedRun {
  readonly input: unknown;
  readonly callClass: CallClass;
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
