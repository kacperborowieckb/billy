import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import { Outbox } from "../approval/outbox.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { mcpQueuedEffectOf } from "../mcp/mcp-queued-effect.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { toolOfCall } from "../model-gateway/tool-of-call.ts";
import type { SpokenChange } from "../receipt/spoken-change.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import { Redactor } from "../tracing/redactor.ts";
import { redactedSpokenOf } from "./redacted-label.ts";
import { assistantPartsOf, isToolCall } from "./tool-steps.ts";
import { TurnProgress } from "./turn-progress.ts";

const spokenLabelOf = ({
  ran,
  notRun,
}: {
  readonly ran?: SpokenChange | undefined;
  readonly notRun?: SpokenChange | undefined;
}): Pick<TargetLabel, "spoken"> => ({
  spoken: {
    ...(ran === undefined ? {} : { ran }),
    ...(notRun === undefined ? {} : { notRun }),
  },
});

export const targetLabelsOfSteps = Effect.fnUntraced(
  function* targetLabelsOfSteps(
    tools: AgentTools,
    eventId: string,
    steps: readonly ModelMessage[]
  ) {
    const progress = yield* TurnProgress;
    const redactor = yield* Redactor;
    const { redact } = redactor;
    const ran = yield* progress.targetLabelsFor(eventId);
    const labels = new Map<string, TargetLabel>(
      [...ran].map(([callId, label]) => [
        callId,
        { ran: label.ran, ...spokenLabelOf({ ran: label.spoken }) },
      ])
    );
    const calls = steps.flatMap((message) =>
      assistantPartsOf(message).filter(isToolCall)
    );
    const granted = yield* progress.grantedCallsFor(eventId);
    for (const { toolCallId, toolName, input } of calls) {
      const tool = toolOfCall(tools, { toolName, input });
      if (tool !== undefined && granted.has(toolCallId)) {
        const shortLine = yield* tool.shortLineOf(input);
        if (Option.isSome(shortLine)) {
          labels.set(toolCallId, {
            ...labels.get(toolCallId),
            ran: redact(shortLine.value),
          });
        }
      }
      const targetLabelOf = tool?.targetLabelOf;
      if (targetLabelOf === undefined || labels.has(toolCallId)) {
        continue;
      }
      const label = yield* targetLabelOf(input);
      if (label?.notRun !== undefined) {
        labels.set(toolCallId, {
          notRun: redact(label.notRun),
          ...spokenLabelOf({
            notRun:
              label.spoken?.notRun === undefined
                ? undefined
                : redactedSpokenOf(redactor, label.spoken.notRun),
          }),
        });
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
