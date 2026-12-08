import type { ModelMessage } from "ai";
import { Effect } from "effect";

import { Outbox } from "../approval/outbox.ts";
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
    for (const { toolCallId, toolName, input } of calls) {
      const targetLabelOf = toolNamed(tools, toolName)?.targetLabelOf;
      if (targetLabelOf === undefined || labels.has(toolCallId)) {
        continue;
      }
      const notRun = (yield* targetLabelOf(input))?.notRun;
      if (notRun !== undefined) {
        labels.set(toolCallId, { notRun: redact(notRun) });
      }
    }
    for (const [callId, target] of yield* progress.grantedCallsFor(eventId)) {
      labels.set(callId, {
        ...labels.get(callId),
        allowedAlwaysTo: redact(target),
      });
    }
    for (const [
      callId,
      { sendsInSeconds },
    ] of yield* (yield* Outbox).queuedOfEvent(eventId)) {
      labels.set(callId, { ...labels.get(callId), sendsInSeconds });
    }
    return labels;
  }
);
