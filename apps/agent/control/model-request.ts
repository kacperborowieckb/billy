import { Schema } from "effect";

import {
  AnthropicMessagesBodySchema,
  anthropicTextOf,
  anthropicToolResultTextOf,
} from "./fake-anthropic-messages.ts";

export type ModelRequestPart =
  | { readonly kind: "text"; readonly text: string }
  | {
      readonly kind: "tool call";
      readonly name: string;
      readonly input: string;
    }
  | { readonly kind: "tool result"; readonly text: string }
  | { readonly kind: "other"; readonly type: string };

export interface ModelRequestRow {
  readonly role: string;
  readonly parts: readonly ModelRequestPart[];
}

export interface ModelRequestTool {
  readonly name: string;
  readonly deferred: boolean;
}

export interface ModelRequest {
  readonly model: string;
  readonly tools: readonly ModelRequestTool[];
  readonly system: string;
  readonly rows: readonly ModelRequestRow[];
}

const TextPartSchema = Schema.Struct({
  type: Schema.Literal("text"),
  text: Schema.String,
});

const ChatCompletionRequestSchema = Schema.Struct({
  model: Schema.String,
  tools: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({ function: Schema.Struct({ name: Schema.String }) })
    )
  ),
  messages: Schema.Array(
    Schema.Struct({
      role: Schema.String,
      content: Schema.Unknown,
      tool_calls: Schema.optionalKey(
        Schema.Array(
          Schema.Struct({
            function: Schema.Struct({
              name: Schema.String,
              arguments: Schema.String,
            }),
          })
        )
      ),
    })
  ),
});

type ChatCompletionMessage =
  (typeof ChatCompletionRequestSchema.Type)["messages"][number];

const isTextPart = Schema.is(TextPartSchema);

const chatContentTexts = (content: unknown): readonly string[] => {
  if (typeof content === "string") {
    return [content];
  }
  return Array.isArray(content)
    ? content.filter(isTextPart).map((part) => part.text)
    : [];
};

const chatRowOf = ({
  role,
  content,
  tool_calls: toolCalls = [],
}: ChatCompletionMessage): ModelRequestRow => ({
  role,
  parts: [
    ...chatContentTexts(content).map((text): ModelRequestPart =>
      role === "tool" ? { kind: "tool result", text } : { kind: "text", text }
    ),
    ...toolCalls.map((call): ModelRequestPart => ({
      kind: "tool call",
      name: call.function.name,
      input: call.function.arguments,
    })),
  ],
});

export const modelRequestOfChatCompletion = (body: unknown): ModelRequest => {
  const {
    model,
    tools = [],
    messages,
  } = Schema.decodeUnknownSync(ChatCompletionRequestSchema)(body);
  return {
    model,
    tools: tools.map((tool) => ({ name: tool.function.name, deferred: false })),
    system: messages
      .filter((message) => message.role === "system")
      .flatMap((message) => chatContentTexts(message.content))
      .join("\n"),
    rows: messages
      .filter((message) => message.role !== "system")
      .map(chatRowOf),
  };
};

type AnthropicContent =
  (typeof AnthropicMessagesBodySchema.Type)["messages"][number]["content"];

type AnthropicBlock = Exclude<AnthropicContent, string>[number];

const anthropicPartOf = (block: AnthropicBlock): ModelRequestPart => {
  if ("text" in block) {
    return { kind: "text", text: block.text };
  }
  if ("tool_use_id" in block) {
    return {
      kind: "tool result",
      text: anthropicToolResultTextOf(block.content),
    };
  }
  if ("name" in block) {
    return {
      kind: "tool call",
      name: block.name,
      input: JSON.stringify(block.input),
    };
  }
  return { kind: "other", type: block.type };
};

const anthropicPartsOf = (
  content: AnthropicContent
): readonly ModelRequestPart[] =>
  typeof content === "string"
    ? [{ kind: "text", text: content }]
    : content.map(anthropicPartOf);

export const modelRequestOfAnthropic = (body: unknown): ModelRequest => {
  const {
    model,
    tools = [],
    system,
    messages,
  } = Schema.decodeUnknownSync(AnthropicMessagesBodySchema)(body);
  return {
    model,
    tools: tools.map((tool) => ({
      name: tool.name,
      deferred: tool.defer_loading === true,
    })),
    system: system === undefined ? "" : anthropicTextOf(system),
    rows: messages.map(({ role, content }) => ({
      role,
      parts: anthropicPartsOf(content),
    })),
  };
};

const partLine = (part: ModelRequestPart) => {
  if (part.kind === "text") {
    return `text ${JSON.stringify(part.text)}`;
  }
  if (part.kind === "tool call") {
    return `tool call ${part.name} ${part.input}`;
  }
  if (part.kind === "tool result") {
    return `tool result ${JSON.stringify(part.text)}`;
  }
  return `block of type ${part.type}`;
};

const rowLines = ({ role, parts }: ModelRequestRow, index: number) =>
  parts.length === 0
    ? [`Row ${index + 1} ${role}: no content`]
    : parts.map((part) => `Row ${index + 1} ${role}: ${partLine(part)}`);

const toolsLine = (title: string, tools: readonly ModelRequestTool[]) =>
  `${title} (${tools.length}): ${tools.length === 0 ? "none" : tools.map(({ name }) => name).join(", ")}`;

export const renderModelRequest = (request: ModelRequest | undefined) =>
  request === undefined
    ? ["Model request of the newest Turn: none, the agent called no model"]
    : [
        `Model request of the newest Turn: model ${request.model}, ${request.rows.length} rows`,
        toolsLine(
          "Definitions always loaded",
          request.tools.filter(({ deferred }) => !deferred)
        ),
        toolsLine(
          "Deferred definitions",
          request.tools.filter(({ deferred }) => deferred)
        ),
        `System: ${JSON.stringify(request.system)}`,
        ...request.rows.flatMap(rowLines),
      ];
