import { Predicate, Schema } from "effect";

import { McpEarlierReadSchema } from "./mcp-earlier-read.ts";

const fieldNamePattern = /^[A-Za-z][A-Za-z0-9_]{0,31}$/u;

const McpFieldNameSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(fieldNamePattern))
);

export const McpInverseSourceSchema = Schema.TaggedUnion({
  CallArgument: { argument: McpFieldNameSchema },
  ResultField: { field: McpFieldNameSchema },
  ResultIds: {
    path: Schema.NonEmptyArray(McpFieldNameSchema),
    oneForEachOf: McpFieldNameSchema,
  },
  EarlierValues: { of: McpFieldNameSchema },
});

export const McpInverseSchema = Schema.Struct({
  tool: Schema.String,
  arguments: Schema.Record(McpFieldNameSchema, McpInverseSourceSchema).pipe(
    Schema.check(Schema.isMinProperties(1))
  ),
  onlyArguments: Schema.optionalKey(Schema.NonEmptyArray(McpFieldNameSchema)),
  earlierRead: Schema.optionalKey(McpEarlierReadSchema),
});

export const McpPinnedDefinitionSchema = Schema.Struct({
  description: Schema.String,
  inputSchema: Schema.Record(Schema.String, Schema.Json),
});

export type McpInverse = typeof McpInverseSchema.Type;

export type McpInverseSource = typeof McpInverseSourceSchema.Type;

export type PinnedInputSchema =
  (typeof McpPinnedDefinitionSchema.Type)["inputSchema"];

export interface McpInverseTool {
  readonly name: string;
  readonly kind?: string | undefined;
  readonly fingerprint?: string | undefined;
  readonly pinnedDefinition?: typeof McpPinnedDefinitionSchema.Type | undefined;
  readonly inverse?: McpInverse | undefined;
}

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

const listLimitKeywords: ReadonlySet<string> = new Set([
  "minItems",
  "maxItems",
]);

const takesAnyIdList = (declared: Readonly<Record<string, unknown>>) => {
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

const isObjectArgument = (declared: Readonly<Record<string, unknown>>) =>
  declared["type"] === "object";

interface MappedSource {
  readonly argument: string;
  readonly declared: Readonly<Record<string, unknown>>;
  readonly from: McpInverseSource;
}

const sourceProblemsOf = (
  source: PinnedInputSchema,
  inverse: McpInverse,
  { argument, declared, from }: MappedSource
): readonly string[] => {
  switch (from._tag) {
    case "ResultField": {
      return takesAnyId(declared)
        ? []
        : [
            `the argument ${argument} takes a result id, but it is not a string or an integer with no limit`,
          ];
    }
    case "ResultIds": {
      const list = mcpArgumentDeclarationOf(source, from.oneForEachOf);
      return [
        ...(takesAnyIdList(declared)
          ? []
          : [
              `the argument ${argument} takes a list of result ids, but it is not a list of strings with no limit but its length`,
            ]),
        ...(list?.["type"] === "array"
          ? []
          : [`the call has no list argument ${from.oneForEachOf}`]),
      ];
    }
    case "EarlierValues": {
      const given = mcpArgumentDeclarationOf(source, from.of);
      return [
        ...(isObjectArgument(declared)
          ? []
          : [
              `the argument ${argument} takes earlier values, but it is not an object`,
            ]),
        ...(given !== undefined && isObjectArgument(given)
          ? []
          : [`the call has no object argument ${from.of}`]),
        ...(inverse.earlierRead === undefined
          ? [
              `the argument ${argument} takes earlier values, but no earlier read is declared`,
            ]
          : []),
      ];
    }
    case "CallArgument": {
      const given = mcpArgumentDeclarationOf(source, from.argument);
      if (given === undefined) {
        return [`the call has no argument ${from.argument}`];
      }
      return acceptsEachValueOf(declared, given)
        ? []
        : [
            `the argument ${argument} does not accept each value of ${from.argument}`,
          ];
    }
    default: {
      return from satisfies never;
    }
  }
};

const alwaysGivenBy = (source: PinnedInputSchema, from: McpInverseSource) => {
  switch (from._tag) {
    case "CallArgument": {
      return requiredOf(source).includes(from.argument);
    }
    case "EarlierValues": {
      return requiredOf(source).includes(from.of);
    }
    default: {
      return true;
    }
  }
};

const argumentProblemsOf = (
  source: PinnedInputSchema,
  target: PinnedInputSchema,
  inverse: McpInverse
) => {
  const mapping = inverse.arguments;
  const problems: string[] = [];
  for (const [argument, from] of Object.entries(mapping)) {
    const declared = mcpArgumentDeclarationOf(target, argument);
    if (declared === undefined) {
      problems.push(`the inverse tool has no argument ${argument}`);
      continue;
    }
    problems.push(
      ...sourceProblemsOf(source, inverse, { argument, declared, from })
    );
  }
  for (const argument of requiredOf(target)) {
    const from = mapping[String(argument)];
    if (from === undefined || !alwaysGivenBy(source, from)) {
      problems.push(
        `the inverse tool needs the argument ${String(argument)}, which the mapping does not always give`
      );
    }
  }
  return problems;
};

const callArgumentsOf = (inverse: McpInverse) => [
  ...Object.values(inverse.arguments).flatMap((from) => {
    switch (from._tag) {
      case "CallArgument": {
        return [from.argument];
      }
      case "ResultIds": {
        return [from.oneForEachOf];
      }
      case "EarlierValues": {
        return [from.of];
      }
      default: {
        return [];
      }
    }
  }),
  ...Object.values(inverse.earlierRead?.arguments ?? {}),
];

const onlyArgumentsProblemsOf = (
  source: PinnedInputSchema,
  inverse: McpInverse
) => {
  const { onlyArguments } = inverse;
  if (onlyArguments === undefined) {
    return [];
  }
  return [
    ...onlyArguments
      .filter(
        (argument) => mcpArgumentDeclarationOf(source, argument) === undefined
      )
      .map(
        (argument) =>
          `it allows the argument ${argument}, which the call does not declare`
      ),
    ...callArgumentsOf(inverse)
      .filter((argument) => !onlyArguments.includes(argument))
      .map(
        (argument) =>
          `it uses the argument ${argument}, which it does not allow`
      ),
  ];
};

const earlierReadProblemsOf = (
  tools: readonly McpInverseTool[],
  source: PinnedInputSchema,
  inverse: McpInverse
) => {
  const { earlierRead } = inverse;
  if (earlierRead === undefined) {
    return [];
  }
  const read = tools.find(({ name }) => name === earlierRead.tool);
  if (
    read?.kind !== "read" ||
    read.fingerprint === undefined ||
    read.pinnedDefinition === undefined
  ) {
    return [
      `its earlier read ${earlierRead.tool} is not a pinned read tool with its pinned definition`,
    ];
  }
  const readSchema = read.pinnedDefinition.inputSchema;
  return Object.entries(earlierRead.arguments).flatMap(
    ([readArgument, callArgument]) => [
      ...(mcpArgumentDeclarationOf(readSchema, readArgument) === undefined
        ? [`its earlier read has no argument ${readArgument}`]
        : []),
      ...(mcpArgumentDeclarationOf(source, callArgument) === undefined
        ? [`the call has no argument ${callArgument}`]
        : []),
    ]
  );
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
  if (source.kind === "read") {
    return [`${declared}, which is a read tool`];
  }
  if (target.kind === "read" || target.kind === "blocked") {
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
  const sourceSchema = source.pinnedDefinition?.inputSchema ?? {};
  return [
    ...argumentProblemsOf(
      sourceSchema,
      target.pinnedDefinition?.inputSchema ?? {},
      inverse
    ),
    ...onlyArgumentsProblemsOf(sourceSchema, inverse),
    ...earlierReadProblemsOf(tools, sourceSchema, inverse),
  ].map((problem) => `${declared} that does not fit: ${problem}`);
};
