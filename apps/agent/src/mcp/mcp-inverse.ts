import { Option, Predicate, Schema } from "effect";

const fieldNamePattern = /^[A-Za-z][A-Za-z0-9_]{0,31}$/u;
const resultIdPattern = /^[A-Za-z0-9_@.:-]{1,256}$/u;

const McpFieldNameSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(fieldNamePattern))
);

export const McpInverseSourceSchema = Schema.TaggedUnion({
  CallArgument: { argument: McpFieldNameSchema },
  ResultField: { field: McpFieldNameSchema },
});

export const McpInverseSchema = Schema.Struct({
  tool: Schema.String,
  arguments: Schema.Record(McpFieldNameSchema, McpInverseSourceSchema).pipe(
    Schema.check(Schema.isMinProperties(1))
  ),
});

export const McpPinnedDefinitionSchema = Schema.Struct({
  description: Schema.String,
  inputSchema: Schema.Record(Schema.String, Schema.Json),
});

export type McpInverse = typeof McpInverseSchema.Type;

type PinnedInputSchema = (typeof McpPinnedDefinitionSchema.Type)["inputSchema"];

export interface McpInverseTool {
  readonly name: string;
  readonly riskClass?: string | undefined;
  readonly fingerprint?: string | undefined;
  readonly pinnedDefinition?: typeof McpPinnedDefinitionSchema.Type | undefined;
  readonly inverse?: McpInverse | undefined;
}

const declarationOf = (inputSchema: PinnedInputSchema, argument: string) => {
  const { properties } = inputSchema;
  if (!Predicate.isObject(properties) || !Object.hasOwn(properties, argument)) {
    return;
  }
  const declared = (properties as Record<string, unknown>)[argument];
  return Predicate.isObject(declared)
    ? (declared as Readonly<Record<string, unknown>>)
    : undefined;
};

const requiredOf = ({ required }: PinnedInputSchema): readonly unknown[] =>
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

const takesAnyId = (declared: Readonly<Record<string, unknown>>) =>
  idTypes.has(declared["type"]) &&
  declared["enum"] === undefined &&
  limitsOf(declared).length === 0;

const acceptsEachValueOf = (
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

const argumentProblemsOf = (
  source: PinnedInputSchema,
  target: PinnedInputSchema,
  mapping: McpInverse["arguments"]
) => {
  const problems: string[] = [];
  for (const [argument, from] of Object.entries(mapping)) {
    const declared = declarationOf(target, argument);
    if (declared === undefined) {
      problems.push(`the inverse tool has no argument ${argument}`);
      continue;
    }
    if (from._tag === "ResultField") {
      if (!takesAnyId(declared)) {
        problems.push(
          `the argument ${argument} takes a result id, but it is not a string or an integer with no limit`
        );
      }
      continue;
    }
    const given = declarationOf(source, from.argument);
    if (given === undefined) {
      problems.push(`the call has no argument ${from.argument}`);
    } else if (!acceptsEachValueOf(declared, given)) {
      problems.push(
        `the argument ${argument} does not accept each value of ${from.argument}`
      );
    }
  }
  for (const argument of requiredOf(target)) {
    const from = mapping[String(argument)];
    const alwaysGiven =
      from?._tag === "ResultField" ||
      (from?._tag === "CallArgument" &&
        requiredOf(source).includes(from.argument));
    if (!alwaysGiven) {
      problems.push(
        `the inverse tool needs the argument ${String(argument)}, which the mapping does not always give`
      );
    }
  }
  return problems;
};

export const mcpInverseProblemsOf = (
  catalogId: string,
  tools: readonly McpInverseTool[],
  source: McpInverseTool
) => {
  const { inverse } = source;
  if (inverse === undefined) {
    return [];
  }
  const declared = `${catalogId} declares an inverse for ${source.name}`;
  const target = tools.find(({ name }) => name === inverse.tool);
  if (target === undefined) {
    return [`${declared} with ${inverse.tool}, which it does not list`];
  }
  if (source.riskClass === "read") {
    return [`${declared}, which is a read tool`];
  }
  if (target.riskClass === "read" || target.riskClass === "blocked") {
    return [`${declared} with ${target.name}, which cannot reverse a change`];
  }
  const unpinned = [source, target].filter(
    ({ fingerprint, pinnedDefinition }) =>
      fingerprint === undefined || pinnedDefinition === undefined
  );
  if (unpinned.length > 0) {
    return unpinned.map(
      ({ name }) =>
        `${declared}, but ${name} has no pin with its pinned definition`
    );
  }
  return argumentProblemsOf(
    source.pinnedDefinition?.inputSchema ?? {},
    target.pinnedDefinition?.inputSchema ?? {},
    inverse.arguments
  ).map((problem) => `${declared} that does not fit: ${problem}`);
};

const ResultIdSchema = Schema.Union([
  Schema.String.pipe(Schema.check(Schema.isPattern(resultIdPattern))),
  Schema.Int,
]);

const ResultObjectSchema = Schema.Record(Schema.String, Schema.Unknown);

const decodeResultId = Schema.decodeUnknownOption(ResultIdSchema);

const decodeStructuredResult = Schema.decodeUnknownOption(ResultObjectSchema);

const decodeTextResult = Schema.decodeUnknownOption(
  Schema.fromJsonString(ResultObjectSchema)
);

export interface InvertedCall {
  readonly args: Readonly<Record<string, Schema.Json | undefined>>;
  readonly result: {
    readonly text: string;
    readonly structured: unknown;
  };
}

export const mcpInverseArgumentsOf = (
  { arguments: mapping }: McpInverse,
  { args, result: { text, structured } }: InvertedCall
): Readonly<Record<string, Schema.Json>> | undefined => {
  const content = decodeStructuredResult(structured).pipe(
    Option.orElse(() => decodeTextResult(text))
  );
  const inverted: Record<string, Schema.Json> = {};
  for (const [argument, from] of Object.entries(mapping)) {
    if (from._tag === "ResultField") {
      const id = Option.flatMap(content, (fields) =>
        decodeResultId(fields[from.field])
      );
      if (Option.isNone(id)) {
        return;
      }
      inverted[argument] = id.value;
      continue;
    }
    const given = args[from.argument];
    if (given !== undefined) {
      inverted[argument] = given;
    }
  }
  return inverted;
};
