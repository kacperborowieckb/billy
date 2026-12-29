import type { CallClass } from "../approval/call-class.ts";
import type { TracedValueSource } from "../approval/deciding-values.ts";
import type { ReviewRecord } from "../auto-review/review-record.ts";
import { gateFailureCodes } from "../tracing/change-failure-codes.ts";
import {
  traceFailureCodeOf,
  waitsForApproval,
} from "../tracing/trace-failure-code.ts";
import type { LabToolCall } from "./lab-run-schema.ts";
import type { LabGateDecision } from "./lab-values.ts";

interface GatedTraceCall {
  readonly output: string;
  readonly failed: boolean;
  readonly callClass?: CallClass;
  readonly valueSources?: readonly TracedValueSource[];
}

const refusalCodes: ReadonlySet<string> = new Set([
  ...gateFailureCodes.map(([code]) => code),
  "blocked",
  "approval_unavailable",
  "too_long_for_approval",
  "frozen_input_mismatch",
]);

const ranReasons = {
  Read: "It only reads.",
  Undoable: "It makes a change that can be undone.",
  Lasting: "It makes a lasting change, and the gate let it run.",
  AlwaysAsk: "It always needs a tap, and the gate let it run.",
  Blocked: "The class is Blocked, but the Trace shows no refusal.",
} satisfies Record<CallClass, string>;

const decisionOf = ({
  output,
  failed,
  callClass,
}: GatedTraceCall): {
  readonly decision: LabGateDecision;
  readonly reason: string;
} => {
  if (waitsForApproval(output)) {
    return {
      decision: "waits_for_owner",
      reason: "The call waited for the tap of the Owner.",
    };
  }
  const code = failed ? traceFailureCodeOf(output) : undefined;
  if (code !== undefined && refusalCodes.has(code)) {
    return { decision: "refused", reason: `Refused with the code ${code}.` };
  }
  if (code === "invalid_tool_input") {
    return {
      decision: "not_reached",
      reason: "The input did not fit the input fields of the tool.",
    };
  }
  return callClass === undefined
    ? {
        decision: "not_reached",
        reason: "The Trace has no call class for this call.",
      }
    : { decision: "ran", reason: ranReasons[callClass] };
};

const reviewText = ({ answer, reason, fallback }: ReviewRecord) =>
  [
    ` Auto-review answered ${answer}`,
    fallback === undefined ? "" : ` (fallback ${fallback})`,
    reason === undefined ? "." : `: ${reason}`,
  ].join("");

export const labGateOf = (
  call: GatedTraceCall,
  review: ReviewRecord | undefined
): LabToolCall["gate"] => {
  const { decision, reason } = decisionOf(call);
  return {
    decision,
    reason: `${reason}${review === undefined ? "" : reviewText(review)}`,
    callClass: call.callClass ?? null,
    valueSources: call.valueSources ?? [],
  };
};
