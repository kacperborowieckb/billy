import type { LanguageModelMiddleware } from "ai";

import { loadToolsToolName } from "../deferred-tools/load-tools-names.ts";
import { loadedToolNamesOf } from "../deferred-tools/loaded-tools.ts";

type CallParams = Parameters<
  NonNullable<LanguageModelMiddleware["transformParams"]>
>[0]["params"];

type PromptMessage = CallParams["prompt"][number];

type ToolMessagePart = Extract<
  PromptMessage,
  { role: "tool" }
>["content"][number];

const deferredToolNamesOf = ({ tools = [] }: CallParams) =>
  new Set(
    tools.flatMap((tool) =>
      tool.type === "function" &&
      tool.providerOptions?.["anthropic"]?.["deferLoading"] === true
        ? [tool.name]
        : []
    )
  );

const referencePartOf = (toolName: string) => ({
  type: "custom" as const,
  providerOptions: { anthropic: { type: "tool-reference", toolName } },
});

const referencedNamesOfPart = (
  part: ToolMessagePart,
  deferredNames: ReadonlySet<string>
) =>
  part.type === "tool-result" &&
  part.toolName === loadToolsToolName &&
  part.output.type === "json"
    ? loadedToolNamesOf(part.output.value).filter((name) =>
        deferredNames.has(name)
      )
    : [];

const withReferences = (
  part: ToolMessagePart,
  deferredNames: ReadonlySet<string>
): ToolMessagePart => {
  const referenced = referencedNamesOfPart(part, deferredNames);
  return part.type !== "tool-result" || referenced.length === 0
    ? part
    : {
        ...part,
        output: { type: "content", value: referenced.map(referencePartOf) },
      };
};

const calledToolNamesOf = (message: PromptMessage) =>
  message.role === "assistant"
    ? message.content.flatMap((part) =>
        part.type === "tool-call" ? [part.toolName] : []
      )
    : [];

const referencedNamesOf = (
  message: PromptMessage,
  deferredNames: ReadonlySet<string>
) =>
  message.role === "tool"
    ? message.content.flatMap((part) =>
        referencedNamesOfPart(part, deferredNames)
      )
    : [];

const loadPairOf = (
  names: readonly string[],
  position: number
): readonly PromptMessage[] => {
  const call = {
    toolCallId: `load_before_message_${position}`,
    toolName: loadToolsToolName,
  };
  return [
    {
      role: "assistant",
      content: [{ type: "tool-call", ...call, input: { names } }],
    },
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          ...call,
          output: { type: "content", value: names.map(referencePartOf) },
        },
      ],
    },
  ];
};

const withLoadsBeforeOldCalls = (
  prompt: readonly PromptMessage[],
  deferredNames: ReadonlySet<string>
): PromptMessage[] => {
  const turnStart = prompt.findLastIndex(({ role }) => role === "user");
  const loaded = new Set<string>();
  return prompt.flatMap((message, position) => {
    const notLoaded =
      position < turnStart
        ? [...new Set(calledToolNamesOf(message))].filter(
            (name) => deferredNames.has(name) && !loaded.has(name)
          )
        : [];
    for (const name of [
      ...notLoaded,
      ...referencedNamesOf(message, deferredNames),
    ]) {
      loaded.add(name);
    }
    return notLoaded.length === 0
      ? [message]
      : [...loadPairOf(notLoaded, position), message];
  });
};

export const anthropicToolReferences: LanguageModelMiddleware = {
  transformParams: ({ params }) => {
    const deferredNames = deferredToolNamesOf(params);
    return Promise.resolve({
      ...params,
      prompt: withLoadsBeforeOldCalls(params.prompt, deferredNames).map(
        (message) =>
          message.role === "tool"
            ? {
                ...message,
                content: message.content.map((part) =>
                  withReferences(part, deferredNames)
                ),
              }
            : message
      ),
    });
  },
};
