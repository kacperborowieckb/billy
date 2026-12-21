import { Schema } from "effect";

const ToolNameSchema = Schema.String.pipe(Schema.check(Schema.isMinLength(1)));

const McpSentMailLookupSchema = Schema.Struct({
  readTool: ToolNameSchema,
  arguments: Schema.Record(Schema.String, Schema.Json),
});

export const McpMailCardSchema = Schema.TaggedUnion({
  Compose: { readDraftTool: ToolNameSchema, saveTool: ToolNameSchema },
  Reply: {
    readMailTool: ToolNameSchema,
    sendTool: ToolNameSchema,
    saveTool: ToolNameSchema,
    sentMail: McpSentMailLookupSchema,
  },
  Forward: { readMailTool: ToolNameSchema, saveTool: ToolNameSchema },
  OnlyFromCard: {},
});

export type McpMailCard = typeof McpMailCardSchema.Type;

interface MailCardTool {
  readonly name: string;
  readonly kind?: string;
  readonly fingerprint?: string;
  readonly mailCard?: McpMailCard;
  readonly grantBounds?: unknown;
  readonly outcome?: unknown;
}

const readToolsOf = (card: McpMailCard): readonly string[] => {
  switch (card._tag) {
    case "Compose": {
      return [card.readDraftTool];
    }
    case "Reply": {
      return [card.readMailTool, card.sentMail.readTool];
    }
    case "Forward": {
      return [card.readMailTool];
    }
    case "OnlyFromCard": {
      return [];
    }
    default: {
      return card satisfies never;
    }
  }
};

const changingToolsOf = (card: McpMailCard): readonly string[] => {
  switch (card._tag) {
    case "Compose":
    case "Forward": {
      return [card.saveTool];
    }
    case "Reply": {
      return [card.sendTool, card.saveTool];
    }
    case "OnlyFromCard": {
      return [];
    }
    default: {
      return card satisfies never;
    }
  }
};

export const mcpMailCardProblemsOf = (
  catalogId: string,
  tools: readonly MailCardTool[],
  { name, fingerprint, mailCard, grantBounds, outcome }: MailCardTool
) => {
  if (mailCard === undefined) {
    return [];
  }
  const named = (toolName: string) =>
    tools.find((tool) => tool.name === toolName);
  const isPinnedRead = (toolName: string) => {
    const tool = named(toolName);
    return (
      tool?.fingerprint !== undefined &&
      (tool.kind === undefined || tool.kind === "read") &&
      tool.mailCard === undefined
    );
  };
  const isPinnedMailTool = (toolName: string) => {
    const tool = named(toolName);
    return tool?.fingerprint !== undefined && tool.mailCard !== undefined;
  };
  return [
    ...(fingerprint === undefined
      ? [`${catalogId} declares a mail card for ${name}, which has no pin`]
      : []),
    ...(outcome === undefined
      ? [
          `${catalogId} declares a mail card for ${name}, which has no Outcome declaration`,
        ]
      : []),
    ...(grantBounds === undefined
      ? []
      : [
          `${catalogId} declares a mail card and Grant bounds for ${name}, but a mail always needs a tap`,
        ]),
    ...readToolsOf(mailCard)
      .filter((toolName) => !isPinnedRead(toolName))
      .map(
        (toolName) =>
          `${catalogId} declares a mail card for ${name} with ${toolName}, which is not a pinned read tool`
      ),
    ...changingToolsOf(mailCard)
      .filter((toolName) => !isPinnedMailTool(toolName))
      .map(
        (toolName) =>
          `${catalogId} declares a mail card for ${name} with ${toolName}, which is not a pinned tool with a mail card`
      ),
  ];
};
