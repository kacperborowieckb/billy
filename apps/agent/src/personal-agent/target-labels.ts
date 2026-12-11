import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import { Outbox } from "../approval/outbox.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { mcpQueuedEffectOf } from "../mcp/mcp-queued-effect.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import { Redactor } from "../tracing/redactor.ts";
import { assistantPartsOf, isToolCall } from "./tool-steps.ts";
import { TurnProgress } from "./turn-progress.ts";

export const targetLabelsOfSteps = Effect.fnUntraced(
  function* targetLabelsOfSteps(
    tools: AgentTools,
    eventId: string,
    steps: readonly ModelMessage[]
  ) {
    const progress = yield* TurnProgress;
    const { redact } = yield* Redactor;
    const ran = yield* progress.targetLabelsFor(eventId);
    const labels = new Map<string, TargetLabel>(
      [...ran].map(([callId, label]) => [callId, { ran: label }])
    );
    const calls = steps.flatMap((message) =>
      assistantPartsOf(message).filter(isToolCall)
    );
    const granted = yield* progress.grantedCallsFor(eventId);
    for (const { toolCallId, toolName, input } of calls) {
      const tool = toolNamed(tools, toolName);
      if (tool !== undefined && granted.has(toolCallId)) {
        const shortLine = yield* tool.shortLineOf(input);
        if (Option.isSome(shortLine)) {
          labels.set(toolCallId, { ran: redact(shortLine.value) });
        }
      }
      const targetLabelOf = tool?.targetLabelOf;
      if (targetLabelOf === undefined || labels.has(toolCallId)) {
        continue;
      }
      const notRun = (yield* targetLabelOf(input))?.notRun;
      if (notRun !== undefined) {
        labels.set(toolCallId, { notRun: redact(notRun) });
      }
    }
    const { catalog } = yield* McpConnections;
    for (const [
      callId,
      { sendsInSeconds, catalogId, tool },
    ] of yield* (yield* Outbox).queuedOfEvent(eventId)) {
      labels.set(callId, {
        ...labels.get(callId),
        sendsInSeconds,
        queuedEffect: mcpQueuedEffectOf(catalog, { catalogId, tool }),
      });
    }
    return labels;
  }
);
