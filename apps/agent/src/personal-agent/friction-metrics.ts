import { Effect } from "effect";

import {
  meteredCallOf,
  meteredCallOfApproval,
} from "../approval/metered-call.ts";
import type { MeteredCall } from "../approval/metered-call.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import type { McpConnections } from "../mcp/mcp-connections.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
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

type McpConnectionsService = McpConnections["Service"];

export interface KnownMcpTargets {
  readonly hasConnection: (catalogId: string) => boolean;
  readonly hasTool: (catalogId: string, toolName: string) => boolean;
}

export const knownMcpTargetsOf = (
  connections: Pick<McpConnectionsService, "catalog">
): KnownMcpTargets => ({
  hasConnection: (catalogId) =>
    connections.catalog.some((entry) => entry.catalogId === catalogId),
  hasTool: (catalogId, toolName) =>
    connections.catalog.some(
      (entry) =>
        entry.catalogId === catalogId &&
        entry.tools.some(({ name }) => name === toolName)
    ),
});

const unverifiedTarget = { tool: callMcpToolToolName, connection: "" };

const verifiedMcpTarget = (
  known: KnownMcpTargets,
  { tool, connection }: MeteredCall
) => {
  if (!known.hasConnection(connection)) {
    return unverifiedTarget;
  }
  return known.hasTool(connection, tool)
    ? { tool, connection }
    : { tool: callMcpToolToolName, connection };
};

const verifiedMeteredCall = (
  known: KnownMcpTargets,
  call: Pick<DeniedCall, "toolName" | "input" | "riskClass">
) => {
  const metered = meteredCallOf(call);
  return call.toolName === callMcpToolToolName
    ? { ...metered, ...verifiedMcpTarget(known, metered) }
    : metered;
};

export const deniedCallRecorder = Effect.fnUntraced(
  function* deniedCallRecorder(
    ownerId: OwnerId,
    eventId: string,
    known: KnownMcpTargets
  ) {
    const metrics = yield* OperatorMetrics;
    const recorded = new Set<string>();
    return ({ toolCallId, code, ...call }: DeniedCall) =>
      recorded.has(toolCallId)
        ? Effect.void
        : Effect.sync(() => recorded.add(toolCallId)).pipe(
            Effect.andThen(
              Effect.suspend(() =>
                metrics.record({
                  kind: "denied_call",
                  result: "denied",
                  path: code,
                  ownerId,
                  eventId,
                  ...verifiedMeteredCall(known, call),
                })
              )
            ),
            Effect.catchCause(() => Effect.void)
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
