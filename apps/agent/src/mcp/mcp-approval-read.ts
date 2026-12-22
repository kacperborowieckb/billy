import { Schema } from "effect";

const argumentNamePattern = /^[A-Za-z][A-Za-z0-9_]{0,31}$/u;
const maxLineTextLength = 300;

const ArgumentNameSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(argumentNamePattern))
);

const LineTextSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1), Schema.isMaxLength(maxLineTextLength))
);

const ReadArgumentsSchema = Schema.Record(Schema.String, ArgumentNameSchema);

export const McpApprovalReadSchema = Schema.TaggedUnion({
  Titles: {
    readTool: Schema.String,
    idsArgument: ArgumentNameSchema,
    readArgument: ArgumentNameSchema,
    titleField: ArgumentNameSchema,
    action: LineTextSchema,
    one: LineTextSchema,
    many: LineTextSchema,
  },
  Changes: {
    readTool: Schema.String,
    readArgumentOf: ReadArgumentsSchema,
    note: LineTextSchema,
  },
  Name: {
    readTool: Schema.String,
    readArgumentOf: ReadArgumentsSchema,
    optionalReadArgumentOf: ReadArgumentsSchema,
    fixedArguments: Schema.optionalKey(
      Schema.Record(ArgumentNameSchema, Schema.Json)
    ),
    firstOf: Schema.optionalKey(ArgumentNameSchema),
    nameField: ArgumentNameSchema,
    whenField: Schema.optionalKey(ArgumentNameSchema),
    targetArgument: ArgumentNameSchema,
    one: LineTextSchema,
  },
});

export type McpApprovalRead = typeof McpApprovalReadSchema.Type;
