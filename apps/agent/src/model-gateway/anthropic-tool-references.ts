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

const withReferences = (
  part: ToolMessagePart,
  deferredNames: ReadonlySet<string>
): ToolMessagePart => {
  if (
    part.type !== "tool-result" ||
    part.toolName !== loadToolsToolName ||
    part.output.type !== "json"
  ) {
    return part;
  }
  const referenced = loadedToolNamesOf(part.output.value).filter((name) =>
    deferredNames.has(name)
  );
  return referenced.length === 0
    ? part
    : {
        ...part,
        output: { type: "content", value: referenced.map(referencePartOf) },
      };
};

export const anthropicToolReferences: LanguageModelMiddleware = {
  transformParams: ({ params }) => {
    const deferredNames = deferredToolNamesOf(params);
    return Promise.resolve({
      ...params,
      prompt: params.prompt.map((message) =>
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
