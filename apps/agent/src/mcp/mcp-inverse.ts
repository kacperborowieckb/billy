import { Schema } from "effect";

import { McpEarlierReadSchema } from "./mcp-earlier-read.ts";
import { McpListChangeSchema } from "./mcp-list-change.ts";
import {
  acceptsEachValueOf,
  acceptsFixedValue,
  isObjectArgument,
  mcpArgumentDeclarationOf,
  requiredOf,
  takesAnyId,
  takesAnyIdList,
} from "./mcp-pinned-definition.ts";
import type {
  McpPinnedDefinitionSchema,
  PinnedInputSchema,
} from "./mcp-pinned-definition.ts";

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
  ListId: {},
  ItemsToPutBack: {},
  ItemsToTakeAway: {},
});

export const McpInverseSchema = Schema.Struct({
  tool: Schema.String,
  arguments: Schema.Record(McpFieldNameSchema, McpInverseSourceSchema).pipe(
    Schema.check(Schema.isMinProperties(1))
  ),
  onlyArguments: Schema.optionalKey(Schema.NonEmptyArray(McpFieldNameSchema)),
  earlierRead: Schema.optionalKey(McpEarlierReadSchema),
  listChange: Schema.optionalKey(McpListChangeSchema),
});

export type McpInverse = typeof McpInverseSchema.Type;

export type McpInverseSource = typeof McpInverseSourceSchema.Type;

export interface McpInverseTool {
  readonly name: string;
  readonly kind?: string | undefined;
  readonly fingerprint?: string | undefined;
  readonly pinnedDefinition?: typeof McpPinnedDefinitionSchema.Type | undefined;
  readonly inverse?: McpInverse | undefined;
}

const listSourceProblemsOf = (argument: string, inverse: McpInverse) =>
  inverse.listChange === undefined
    ? [`the argument ${argument} takes a list, but no list change is declared`]
    : [];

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
    case "ListId": {
      return [
        ...(takesAnyId(declared)
          ? []
          : [
              `the argument ${argument} takes the id of a list, but it is not a string or an integer with no limit`,
            ]),
        ...listSourceProblemsOf(argument, inverse),
      ];
    }
    case "ItemsToPutBack":
    case "ItemsToTakeAway": {
      return [
        ...(takesAnyIdList(declared)
          ? []
          : [
              `the argument ${argument} takes list items, but it is not a list of strings with no limit but its length`,
            ]),
        ...listSourceProblemsOf(argument, inverse),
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
    case "ItemsToPutBack":
    case "ItemsToTakeAway": {
      return false;
    }
    case "ResultField":
    case "ResultIds":
    case "ListId": {
      return true;
    }
    default: {
      return from satisfies never;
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

const changedListArgumentsOf = ({ listChange }: McpInverse) =>
  [listChange?.adds, listChange?.removes].filter(
    (argument) => argument !== undefined
  );

const listChangeProblemsOf = (
  source: PinnedInputSchema,
  inverse: McpInverse
) => {
  const readsLists =
    inverse.earlierRead !== undefined && "items" in inverse.earlierRead.values;
  if (inverse.listChange === undefined) {
    return readsLists
      ? ["its earlier read gives lists, but no list change is declared"]
      : [];
  }
  const changed = changedListArgumentsOf(inverse);
  return [
    ...(readsLists
      ? []
      : ["it declares a list change, but no earlier read gives the lists"]),
    ...(changed.length === 0
      ? ["its list change names no argument of the call"]
      : []),
    ...changed
      .filter(
        (argument) =>
          mcpArgumentDeclarationOf(source, argument)?.["type"] !== "array"
      )
      .map((argument) => `the call has no list argument ${argument}`),
  ];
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
  ...changedListArgumentsOf(inverse),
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
  const fixedProblems = Object.entries(
    earlierRead.fixedArguments ?? {}
  ).flatMap(([readArgument, value]) =>
    acceptsFixedValue(mcpArgumentDeclarationOf(readSchema, readArgument), value)
      ? []
      : [`its earlier read does not accept the fixed argument ${readArgument}`]
  );
  const mappedProblems = Object.entries(earlierRead.arguments).flatMap(
    ([readArgument, callArgument]) => [
      ...(mcpArgumentDeclarationOf(readSchema, readArgument) === undefined
        ? [`its earlier read has no argument ${readArgument}`]
        : []),
      ...(mcpArgumentDeclarationOf(source, callArgument) === undefined
        ? [`the call has no argument ${callArgument}`]
        : []),
    ]
  );
  return [...fixedProblems, ...mappedProblems];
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
    ...listChangeProblemsOf(sourceSchema, inverse),
    ...earlierReadProblemsOf(tools, sourceSchema, inverse),
  ].map((problem) => `${declared} that does not fit: ${problem}`);
};
