import { Effect } from "effect";

import { withDeferredTools } from "../deferred-tools/deferred-tools.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import { Redactor } from "../tracing/redactor.ts";
import type { ModelTurnTask } from "./storage-values.ts";
import { TurnProgress } from "./turn-progress.ts";

interface RunTools {
  readonly eventId: string;
  readonly task: ModelTurnTask;
  readonly tools: AgentTools;
}

export const conversationTools = Effect.fnUntraced(function* conversationTools({
  eventId,
  task,
  tools,
}: RunTools) {
  const modelGateway = yield* ModelGateway;
  return modelGateway.supportsToolReferences(task)
    ? withDeferredTools(
        {
          eventId,
          progress: yield* TurnProgress,
          redactor: yield* Redactor,
        },
        tools
      )
    : tools;
});

export const sideSessionTools: typeof conversationTools = ({ tools }) =>
  Effect.succeed(tools);
