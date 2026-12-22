import { Predicate, Schema } from "effect";

export const McpPinnedDefinitionSchema = Schema.Struct({
  description: Schema.String,
  inputSchema: Schema.Record(Schema.String, Schema.Json),
});

export type PinnedInputSchema =
  (typeof McpPinnedDefinitionSchema.Type)["inputSchema"];

export const mcpArgumentDeclarationOf = (
  inputSchema: PinnedInputSchema,
  argument: string
) => {
  const { properties } = inputSchema;
  if (!Predicate.isObject(properties) || !Object.hasOwn(properties, argument)) {
    return;
  }
  const declared = (properties as Record<string, unknown>)[argument];
  return Predicate.isObject(declared)
    ? (declared as Readonly<Record<string, unknown>>)
    : undefined;
};

export const requiredOf = ({
  required,
}: PinnedInputSchema): readonly unknown[] =>
  Array.isArray(required) ? required : [];

const idTypes: ReadonlySet<unknown> = new Set(["string", "integer"]);

const keywordsThatLimitNothing: ReadonlySet<string> = new Set([
  "type",
  "enum",
  "description",
  "title",
  "examples",
  "default",
  "$comment",
  "x-google-enum-descriptions",
]);

const limitsOf = (declared: Readonly<Record<string, unknown>>) =>
  Object.entries(declared).filter(
    ([keyword]) => !keywordsThatLimitNothing.has(keyword)
  );

const keepsEachLimitOf = (
  target: Readonly<Record<string, unknown>>,
  source: Readonly<Record<string, unknown>>
) =>
  limitsOf(target).every(
    ([keyword, limit]) =>
      JSON.stringify(source[keyword]) === JSON.stringify(limit)
  );

export const takesAnyId = (declared: Readonly<Record<string, unknown>>) =>
  idTypes.has(declared["type"]) &&
  declared["enum"] === undefined &&
  limitsOf(declared).length === 0;

export const acceptsEachValueOf = (
  target: Readonly<Record<string, unknown>>,
  source: Readonly<Record<string, unknown>>
) => {
  if (
    typeof source["type"] !== "string" ||
    source["type"] !== target["type"] ||
    !keepsEachLimitOf(target, source)
  ) {
    return false;
  }
  const { enum: accepted } = target;
  if (!Array.isArray(accepted)) {
    return true;
  }
  const given = source["enum"];
  return Array.isArray(given) && given.every((one) => accepted.includes(one));
};

const listLimitKeywords: ReadonlySet<string> = new Set([
  "minItems",
  "maxItems",
]);

export const takesAnyIdList = (declared: Readonly<Record<string, unknown>>) => {
  const { items } = declared;
  return (
    declared["type"] === "array" &&
    Predicate.isObject(items) &&
    takesAnyId(items as Readonly<Record<string, unknown>>) &&
    limitsOf(declared).every(
      ([keyword]) => keyword === "items" || listLimitKeywords.has(keyword)
    )
  );
};

export const isObjectArgument = (declared: Readonly<Record<string, unknown>>) =>
  declared["type"] === "object";

export const acceptsFixedValue = (
  declared: Readonly<Record<string, unknown>> | undefined,
  value: Schema.Json
) =>
  declared !== undefined &&
  (!Array.isArray(declared["enum"]) || declared["enum"].includes(value));
