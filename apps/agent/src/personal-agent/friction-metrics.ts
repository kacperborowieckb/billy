import { Effect } from "effect";

import {
  meteredCallOf,
  meteredCallOfApproval,
} from "../approval/metered-call.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import type { UntappedCall } from "../model-gateway/tool-approval.ts";
import type { OwnerId } from "../owner-id.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import type { ApprovalAnswerMetric } from "../tracing/operator-metrics.ts";

export const untappedCallRecorder = Effect.fnUntraced(
  function* untappedCallRecorder(ownerId: OwnerId, eventId: string) {
    const metrics = yield* OperatorMetrics;
    return ({ toolCallId, toolName, input, riskClass, path }: UntappedCall) =>
      metrics.record({
        kind: "untapped_call",
        result: "ran",
        path,
        ownerId,
        eventId,
        subjectId: `${eventId}/${toolCallId}`,
        ...meteredCallOf({ toolName, input, riskClass }),
      });
  }
);

interface AnsweredApproval extends Pick<
  ApprovalAnswerMetric,
  "ownerId" | "eventId" | "result" | "path"
> {
  readonly approval: PendingApproval;
  readonly selectedChoice?: number | undefined;
}

export const recordApprovalAnswerMetric = Effect.fnUntraced(
  function* recordApprovalAnswerMetric({
    approval,
    selectedChoice,
    ...answer
  }: AnsweredApproval) {
    const metrics = yield* OperatorMetrics;
    yield* metrics.record({
      kind: "approval_answer",
      subjectId: approval.pendingApprovalId,
      ...answer,
      ...meteredCallOfApproval(approval, selectedChoice),
    });
  }
);
