import { Predicate, Schema } from "effect";

const fieldNamePattern = /^[A-Za-z][A-Za-z0-9_]{0,31}$/u;
const itemWordPattern = /^[a-z][a-z ]{0,31}$/u;
const httpsOriginPattern = /^https:\/\/[a-z0-9.-]+$/u;

const FieldNameSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(fieldNamePattern))
);

const McpItemReadSchema = Schema.Struct({
  tool: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  idArgument: FieldNameSchema,
  versionField: FieldNameSchema,
  nameField: FieldNameSchema,
});

export type McpItemRead = typeof McpItemReadSchema.Type;

const McpItemLinkSchema = Schema.Struct({
  field: FieldNameSchema,
  origin: Schema.String.pipe(
    Schema.check(Schema.isPattern(httpsOriginPattern))
  ),
});

export type McpItemLink = typeof McpItemLinkSchema.Type;

export const McpPrivateAdditionSchema = Schema.Struct({
  item: Schema.String.pipe(Schema.check(Schema.isPattern(itemWordPattern))),
  onlyArguments: Schema.NonEmptyArray(FieldNameSchema),
  ownItemArgument: Schema.optionalKey(FieldNameSchema),
  itemRead: McpItemReadSchema,
  link: Schema.optionalKey(McpItemLinkSchema),
});

export type McpPrivateAddition = typeof McpPrivateAdditionSchema.Type;

interface PrivateAdditionTool {
  readonly name: string;
  readonly kind?: string;
  readonly fingerprint?: string;
  readonly privateAddition?: McpPrivateAddition;
  readonly outcome?: unknown;
  readonly mailCard?: unknown;
  readonly deletion?: unknown;
  readonly send?: unknown;
  readonly permissionChange?: unknown;
  readonly payment?: unknown;
}

const reachesFurther = ({
  mailCard,
  deletion,
  send,
  permissionChange,
  payment,
}: PrivateAdditionTool) =>
  [mailCard, deletion, send, permissionChange, payment].some(
    (mark) => mark !== undefined
  );

const isPinnedRead = (tool: PrivateAdditionTool | undefined) =>
  tool?.fingerprint !== undefined &&
  (tool.kind === undefined || tool.kind === "read");

export const mcpPrivateAdditionProblemsOf = (
  catalogId: string,
  tools: readonly PrivateAdditionTool[],
  tool: PrivateAdditionTool
) => {
  const { privateAddition } = tool;
  if (privateAddition === undefined) {
    return [];
  }
  const { onlyArguments, ownItemArgument, itemRead } = privateAddition;
  return [
    ...(tool.kind === "write" ? [] : ["its kind is not write"]),
    ...(tool.fingerprint === undefined ? ["it has no pin"] : []),
    ...(Predicate.hasProperty(tool.outcome, "confirmedId")
      ? []
      : ["its Outcome declaration names no id"]),
    ...(reachesFurther(tool)
      ? ["it also declares that the call sends, deletes, shares, or pays"]
      : []),
    ...(ownItemArgument === undefined || onlyArguments.includes(ownItemArgument)
      ? []
      : [
          `it names its own item with ${ownItemArgument}, which it does not allow`,
        ]),
    ...(isPinnedRead(tools.find(({ name }) => name === itemRead.tool))
      ? []
      : [
          `it reads the item with ${itemRead.tool}, which is not a pinned read`,
        ]),
  ].map(
    (problem) =>
      `${catalogId} declares a private addition for ${tool.name}, but ${problem}`
  );
};

export const itemLinkIn = (
  link: McpItemLink | undefined,
  result: Readonly<Record<string, unknown>>
) => {
  const value = link === undefined ? undefined : result[link.field];
  if (typeof value !== "string" || !URL.canParse(value)) {
    return;
  }
  const { href, origin } = new URL(value);
  return origin === link?.origin ? href : undefined;
};
