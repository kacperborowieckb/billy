import { Schema } from "effect";

import type { ChatCompletionBodySchema } from "./fake-completion.ts";
import type { FakeModelUsage } from "./fake-model-call.ts";

const TextBlockSchema = Schema.Struct({
  type: Schema.Literal("text"),
  text: Schema.String,
});

const ToolUseBlockSchema = Schema.Struct({
  type: Schema.Literal("tool_use"),
  id: Schema.String,
  name: Schema.String,
  input: Schema.Unknown,
});

const ToolReferenceBlockSchema = Schema.Struct({
  type: Schema.Literal("tool_reference"),
  tool_name: Schema.String,
});

const ToolResultBlockSchema = Schema.Struct({
  type: Schema.Literal("tool_result"),
  tool_use_id: Schema.String,
  content: Schema.Union([
    Schema.String,
    Schema.Array(Schema.Union([TextBlockSchema, ToolReferenceBlockSchema])),
  ]),
});

const OtherBlockSchema = Schema.Struct({ type: Schema.String });

const ContentBlockSchema = Schema.Union([
  TextBlockSchema,
  ToolUseBlockSchema,
  ToolResultBlockSchema,
  OtherBlockSchema,
]);

type ContentBlock = typeof ContentBlockSchema.Type;

const ContentSchema = Schema.Union([
  Schema.String,
  Schema.Array(ContentBlockSchema),
]);

const RequestToolSchema = Schema.Struct({
  name: Schema.String,
  defer_loading: Schema.optionalKey(Schema.Boolean),
});

export const AnthropicMessagesBodySchema = Schema.Struct({
  model: Schema.String,
  tools: Schema.optionalKey(Schema.Array(RequestToolSchema)),
  system: Schema.optionalKey(ContentSchema),
  messages: Schema.Array(
    Schema.Struct({ role: Schema.String, content: ContentSchema })
  ),
});

type ChatMessage = (typeof ChatCompletionBodySchema.Type)["messages"][number];

const isText = (block: ContentBlock) => Schema.is(TextBlockSchema)(block);

const isToolResult = (block: ContentBlock) =>
  Schema.is(ToolResultBlockSchema)(block);

export const anthropicTextOf = (content: typeof ContentSchema.Type) =>
  typeof content === "string"
    ? content
    : content
        .filter(isText)
        .map((block) => block.text)
        .join("");

export const fakeToolReferenceStart = "[Loaded definition of ";

const fakeToolReferenceText = (toolName: string) =>
  `${fakeToolReferenceStart}${toolName}]`;

export const anthropicToolResultTextOf = (
  content: (typeof ToolResultBlockSchema.Type)["content"]
) =>
  typeof content === "string"
    ? content
    : content
        .map((block) =>
          block.type === "text"
            ? block.text
            : fakeToolReferenceText(block.tool_name)
        )
        .join("");

const referencedToolNamesOf = ({
  messages,
}: typeof AnthropicMessagesBodySchema.Type) =>
  messages.flatMap(({ content }) =>
    typeof content === "string"
      ? []
      : content
          .filter(isToolResult)
          .flatMap((block) =>
            typeof block.content === "string"
              ? []
              : block.content.flatMap((part) =>
                  part.type === "tool_reference" ? [part.tool_name] : []
                )
          )
  );

export const toolReferenceProblemOf = (
  body: typeof AnthropicMessagesBodySchema.Type
) => {
  const { tools = [] } = body;
  if (tools.length > 0 && tools.every((tool) => tool.defer_loading === true)) {
    return "At least one tool must have defer_loading=false. All tools cannot be deferred.";
  }
  const names = new Set(tools.map(({ name }) => name));
  const missing = referencedToolNamesOf(body).find((name) => !names.has(name));
  return missing === undefined
    ? undefined
    : `Tool reference '${missing}' not found in available tools`;
};

const chatMessagesOf = ({
  role,
  content,
}: (typeof AnthropicMessagesBodySchema.Type)["messages"][number]): ChatMessage[] => {
  if (typeof content === "string") {
    return [{ role, content }];
  }
  const toolResults = content.filter(isToolResult).map((block) => ({
    role: "tool",
    content: anthropicToolResultTextOf(block.content),
  }));
  const texts = content.filter(isText).map((block) => ({
    role,
    content: block.text,
  }));
  return [...toolResults, ...texts];
};

export const chatCompletionOfMessages = (
  body: typeof AnthropicMessagesBodySchema.Type
): typeof ChatCompletionBodySchema.Type => ({
  model: body.model,
  messages: [
    ...(body.system === undefined
      ? []
      : [{ role: "system", content: anthropicTextOf(body.system) }]),
    ...body.messages.flatMap(chatMessagesOf),
  ],
});

const FakeToolCallSchema = Schema.Struct({
  id: Schema.String,
  function: Schema.Struct({ name: Schema.String, arguments: Schema.String }),
});

const FakeAssistantMessageSchema = Schema.Struct({
  content: Schema.NullOr(Schema.String),
  tool_calls: Schema.optionalKey(Schema.Array(FakeToolCallSchema)),
});

export const anthropicMessageOf = ({
  id,
  model,
  message,
  usage,
}: {
  readonly id: string;
  readonly model: string;
  readonly message: unknown;
  readonly usage: FakeModelUsage;
}) => {
  const { content, tool_calls: toolCalls = [] } = Schema.decodeUnknownSync(
    FakeAssistantMessageSchema
  )(message);
  return {
    id,
    type: "message",
    role: "assistant",
    model,
    content: [
      ...(content === null ? [] : [{ type: "text", text: content }]),
      ...toolCalls.map((call) => ({
        type: "tool_use",
        id: call.id,
        name: call.function.name,
        input: JSON.parse(call.function.arguments),
      })),
    ],
    stop_reason: toolCalls.length > 0 ? "tool_use" : "end_turn",
    stop_sequence: null,
    usage: {
      input_tokens: usage.inputTokens,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation: {
        ephemeral_5m_input_tokens: 0,
        ephemeral_1h_input_tokens: 0,
      },
      output_tokens: usage.outputTokens,
    },
  };
};
