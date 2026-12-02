import { Effect } from "effect";

import {
  meteredCallOf,
  meteredCallOfApproval,
} from "../approval/metered-call.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import type {
  DeniedCall,
  UntappedCall,
} from "../model-gateway/tool-approval.ts";
import type { OwnerId } from "../owner-id.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import type { ApprovalAnswerMetric } from "../tracing/operator-metrics.ts";

export const untappedCallRecorder = Effect.fnUntraced(
  function* untappedCallRecorder(ownerId: OwnerId, eventId: string) {
    const metrics = yield* OperatorMetrics;
    return ({ toolName, input, riskClass, path }: UntappedCall) =>
      metrics.record({
        kind: "untapped_call",
        result: "ran",
        path,
        ownerId,
        eventId,
        ...meteredCallOf({ toolName, input, riskClass }),
      });
  }
);

export const deniedCallRecorder = Effect.fnUntraced(
  function* deniedCallRecorder(ownerId: OwnerId, eventId: string) {
    const metrics = yield* OperatorMetrics;
    const recorded = new Set<string>();
    return ({ toolName, toolCallId, input, riskClass, code }: DeniedCall) =>
      recorded.has(toolCallId)
        ? Effect.void
        : Effect.sync(() => recorded.add(toolCallId)).pipe(
            Effect.andThen(
              metrics.record({
                kind: "denied_call",
                result: "denied",
                path: code,
                ownerId,
                eventId,
                ...meteredCallOf({ toolName, input, riskClass }),
              })
            )
          );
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
      ...answer,
      ...meteredCallOfApproval(approval, selectedChoice),
    });
  }
);
