import type { ToolCallPart } from "ai";

import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { ModelReply } from "../model-gateway/model-gateway.ts";
import type { ModelStep } from "../model-gateway/model-step.ts";
import { reactToolName } from "./react-tool.ts";
import { staySilentToolName } from "./stay-silent-tool.ts";
import { assistantPartsOf } from "./tool-steps.ts";

interface WrittenOutcome {
  readonly name: string;
  readonly input: Readonly<Record<string, string>>;
}

const emojis =
  /\p{RGI_Emoji}|\p{Extended_Pictographic}(?:\u{200D}\p{Extended_Pictographic})*/gv;

const formattingAround = /^[\s`*_~"'()[\].]+|[\s`*_~"'()[\].]+$/gu;

const outcomeWrittenIn = (
  text: string,
  defaultReaction: string
): WrittenOutcome | undefined => {
  const name = text.replaceAll(emojis, " ").replaceAll(formattingAround, "");
  const [emoji = defaultReaction] = text.match(emojis) ?? [];
  if (name === reactToolName) {
    return { name, input: { emoji } };
  }
  return name === staySilentToolName ? { name, input: {} } : undefined;
};

const withCallInPlaceOfText = (
  steps: readonly ModelStep[],
  call: ToolCallPart
): readonly ModelStep[] => {
  const last = steps.at(-1);
  return last === undefined
    ? steps
    : [
        ...steps.slice(0, -1),
        {
          ...last,
          responseMessages: last.responseMessages.map((message) =>
            message.role === "assistant"
              ? {
                  ...message,
                  content: [
                    ...assistantPartsOf(message).filter(
                      (part) => part.type !== "text"
                    ),
                    call,
                  ],
                }
              : message
          ),
        },
      ];
};

export const withWrittenOutcomeCalled = (
  reply: ModelReply,
  tools: AgentTools,
  defaultReaction: string
): ModelReply => {
  if (reply.endedWith.length > 0) {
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
    steps: withCallInPlaceOfText(reply.steps, {
      type: "tool-call",
      toolCallId: callId,
      toolName: name,
      input,
    }),
    endedWith: [{ callId, name, input: JSON.stringify(input) }],
  };
};
