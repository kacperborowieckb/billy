import type { ModelMessage } from "ai";

import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { ModelReply } from "../model-gateway/model-gateway.ts";
import type { ModelStep } from "../model-gateway/model-step.ts";
import { reactToolName } from "./react-tool.ts";
import { staySilentToolName } from "./stay-silent-tool.ts";
import { withoutReplyText } from "./stub-reply.ts";

interface WrittenOutcome {
  readonly name: string;
  readonly input: Readonly<Record<string, string>>;
}

const textFormatting = /[\s`*"'()[\].]+/gu;

const nameWithEmoji =
  /^(?<name>[a-z_]+)(?: ?(?<emoji>\p{Extended_Pictographic}[^\p{L}\p{N}\s]*))?$/u;

const outcomeWrittenIn = (
  text: string,
  defaultReaction: string
): WrittenOutcome | undefined => {
  const { name, emoji } =
    nameWithEmoji.exec(text.replaceAll(textFormatting, " ").trim())?.groups ??
    {};
  if (name === reactToolName) {
    return { name, input: { emoji: emoji ?? defaultReaction } };
  }
  return name === staySilentToolName ? { name, input: {} } : undefined;
};

const withLastStepMessage = (
  steps: readonly ModelStep[],
  message: ModelMessage
): readonly ModelStep[] =>
  steps.map((step, index) =>
    index === steps.length - 1
      ? { ...step, responseMessages: [...step.responseMessages, message] }
      : step
  );

export const withWrittenOutcomeCalled = (
  reply: ModelReply,
  tools: AgentTools,
  defaultReaction: string
): ModelReply => {
  if (reply.endedWith.length > 0 || reply.awaitingApproval.length > 0) {
    return reply;
  }
  const written = outcomeWrittenIn(reply.text, defaultReaction);
  if (written === undefined || toolNamed(tools, written.name) === undefined) {
    return reply;
  }
  const { name, input } = written;
  const callId = `written_as_text_${crypto.randomUUID()}`;
  return {
    ...reply,
    text: "",
    steps: withLastStepMessage(withoutReplyText(reply.steps), {
      role: "assistant",
      content: [
        { type: "tool-call", toolCallId: callId, toolName: name, input },
      ],
    }),
    endedWith: [{ callId, name, input: JSON.stringify(input) }],
  };
};
