import { Effect, Option } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { mcpCallGrantOf } from "./mcp-call-grant.ts";
import type { McpCallOutput } from "./mcp-call-output.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { reversibleMcpInverseOf } from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

export const grantGoneReason =
  "The permission to send this with no tap is gone, so nothing was sent. Tell the Owner that it was not sent.";

export const queuedChangeNotice = (seconds: number) =>
  `Code makes this change in ${seconds} s. The Owner sees no line about it, so name it in your reply and say that you are doing it. Never say that it is done. When the Owner says "undo that" before then, code stops it.`;

export const queuedSendNotice = (seconds: number) =>
  `Code sends this in ${seconds} s. Under your reply, the Owner gets an Undo button that stops it before then. Tell the Owner that it goes out in ${seconds} s. Never say that it is sent.`;

export interface SendToQueue {
  readonly eventId: string;
  readonly toolCallId: string;
  readonly entry: McpCatalogEntry;
  readonly input: McpCallInput;
  readonly sentArguments: Readonly<Record<string, unknown>>;
  readonly expectedFingerprint: string;
}

export const queuedSendOutputOf = Effect.fnUntraced(
  function* queuedSendOutputOf(
    services: McpToolServices,
    {
      eventId,
      toolCallId,
      entry,
      input,
      sentArguments,
      expectedFingerprint,
    }: SendToQueue
  ): Effect.fn.Return<McpCallOutput, ToolFailed> {
    const grant = mcpCallGrantOf(services, input);
    const queued =
      grant === undefined
        ? Option.none()
        : yield* services.queueSend({
            eventId,
            toolCallId,
            grant,
            arguments: sentArguments,
            expectedFingerprint,
            delayMillis: services.behavior.outboxDelayMillis,
          });
    if (Option.isNone(queued)) {
      return yield* Effect.fail(new ToolFailed({ message: grantGoneReason }));
    }
    const { sendsInSeconds } = queued.value;
    const output = {
      connection: entry.displayName,
      tool: input.tool,
      status: "queued",
    } as const;
    return reversibleMcpInverseOf(services, entry, input) === undefined
      ? { ...output, notice: queuedSendNotice(sendsInSeconds) }
      : {
          ...output,
          canBeUndone: true,
          notice: queuedChangeNotice(sendsInSeconds),
        };
  }
);
