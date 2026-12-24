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

const formatting = /[\s`*_~"'()[\].]+/gu;

const nameAmongEmojis =
  /^(?<before>[[\p{Emoji}\p{Emoji_Component}\s`*_~"'\(\)\[\].]--[0-9#]]*)(?<name>[a-z]+(?:_[a-z]+)*)(?<after>[[\p{Emoji}\p{Emoji_Component}\s`*_~"'\(\)\[\].]--[0-9#]]*)$/v;

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

const firstEmojiOf = (text: string) => {
  const [first] = graphemes.segment(text.replaceAll(formatting, ""));
  return first?.segment;
};

export const outcomeWrittenIn = (
  text: string,
  defaultReaction: string
): WrittenOutcome | undefined => {
  const {
    before = "",
    name,
    after = "",
  } = nameAmongEmojis.exec(text)?.groups ?? {};
  if (name === reactToolName) {
    return {
      name,
      input: { emoji: firstEmojiOf(`${before}${after}`) ?? defaultReaction },
    };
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
