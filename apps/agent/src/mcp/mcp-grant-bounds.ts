import { Option, Predicate, Schema } from "effect";

import { queuedEffects } from "../receipt/queued-send-line.ts";
import type { McpInverse } from "./mcp-inverse.ts";
import type { McpPinnedDefinitionSchema } from "./mcp-pinned-definition.ts";
import {
  mcpResultIdsAt,
  mcpResultObjectOf,
  mcpValueAt,
} from "./mcp-result-path.ts";
import type { McpResultContent } from "./mcp-result-path.ts";

const fieldNamePattern = /^[A-Za-z][A-Za-z0-9_]{0,31}$/u;
const maxLabelLength = 32;

const McpFieldNameSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(fieldNamePattern))
);

const BoundLabelSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1), Schema.isMaxLength(maxLabelLength))
);

const McpFieldPathSchema = Schema.NonEmptyArray(McpFieldNameSchema);

export const McpContainerLookupSchema = Schema.Struct({
  tool: Schema.String,
  arguments: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
  items: McpFieldPathSchema,
  id: McpFieldNameSchema,
  name: McpFieldNameSchema,
  parent: Schema.optionalKey(McpFieldNameSchema),
  nextPage: Schema.optionalKey(McpFieldNameSchema),
  nameArgument: Schema.optionalKey(McpFieldNameSchema),
});

export type McpContainerLookup = typeof McpContainerLookupSchema.Type;

export const McpGrantBoundSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("exactValues"),
    label: BoundLabelSchema,
    itemField: Schema.optionalKey(McpFieldNameSchema),
  }),
  Schema.Struct({
    kind: Schema.Literal("numberRange"),
    label: BoundLabelSchema,
  }),
  Schema.Struct({
    kind: Schema.Literal("container"),
    label: BoundLabelSchema,
    lookup: Schema.optionalKey(McpContainerLookupSchema),
    idFields: Schema.optionalKey(Schema.NonEmptyArray(McpFieldNameSchema)),
    readParent: Schema.optionalKey(Schema.Literal(true)),
  }),
  Schema.Struct({
    kind: Schema.Literal("timeWindow"),
    end: McpFieldNameSchema,
    timeZone: Schema.optionalKey(McpFieldNameSchema),
  }),
]);

export const McpGrantBoundsSchema = Schema.Record(
  McpFieldNameSchema,
  McpGrantBoundSchema
).pipe(Schema.check(Schema.isMinProperties(1)));

export type McpGrantBounds = typeof McpGrantBoundsSchema.Type;

export const McpOutcomeSchema = Schema.Union([
  Schema.Struct({
    confirmedId: Schema.NonEmptyArray(McpFieldNameSchema),
    failure: Schema.optionalKey(Schema.NonEmptyArray(McpFieldNameSchema)),
    effect: Schema.optionalKey(Schema.Literals(queuedEffects)),
  }),
  Schema.Struct({
    confirmedWithoutError: Schema.Literal(true),
    effect: Schema.optionalKey(Schema.Literals(queuedEffects)),
  }),
]);

export type McpOutcome = typeof McpOutcomeSchema.Type;

interface GrantedTool {
  readonly name: string;
  readonly fingerprint?: string | undefined;
  readonly pinnedDefinition?: typeof McpPinnedDefinitionSchema.Type | undefined;
  readonly grantBounds?: McpGrantBounds | undefined;
  readonly outcome?: McpOutcome | undefined;
  readonly inverse?: McpInverse | undefined;
}

const readParentProblemsOf = (declared: string, tool: GrantedTool) =>
  Object.entries(tool.grantBounds ?? {}).flatMap(([argument, bound]) => {
    if (bound.kind !== "container") {
      return [];
    }
    if (bound.readParent === true && bound.idFields !== undefined) {
      return [
        `${declared} with the container ${argument}, which reads its parent and also names id fields`,
      ];
    }
    return bound.readParent === true &&
      tool.inverse?.earlierRead?.parent === undefined
      ? [
          `${declared} with the container ${argument}, which reads its parent, but no earlier read gives a parent`,
        ]
      : [];
  });

const declaredArgumentsOf = (tool: GrantedTool): ReadonlySet<string> => {
  const properties = tool.pinnedDefinition?.inputSchema["properties"];
  return new Set(Predicate.isObject(properties) ? Object.keys(properties) : []);
};

const namedArgumentsOf = (bounds: McpGrantBounds) =>
  Object.entries(bounds).flatMap(([argument, bound]) => [
    argument,
    ...(bound.kind === "timeWindow"
      ? [bound.end, ...(bound.timeZone === undefined ? [] : [bound.timeZone])]
      : []),
  ]);

export const mcpGrantProblemsOf = (catalogId: string, tool: GrantedTool) => {
  const { grantBounds } = tool;
  if (grantBounds === undefined) {
    return [];
  }
  const declared = `${catalogId} declares Grant bounds for ${tool.name}`;
  if (tool.fingerprint === undefined || tool.pinnedDefinition === undefined) {
    return [`${declared}, which has no pin with its pinned definition`];
  }
  const problems =
    tool.outcome === undefined
      ? [`${declared}, which has no Outcome declaration`]
      : [];
  problems.push(...readParentProblemsOf(declared, tool));
  const known = declaredArgumentsOf(tool);
  const named = namedArgumentsOf(grantBounds);
  problems.push(
    ...named
      .filter((argument) => !known.has(argument))
      .map(
        (argument) =>
          `${declared} with the argument ${argument}, which its pinned definition does not declare`
      ),
    ...named
      .filter((argument, index) => named.indexOf(argument) !== index)
      .map((argument) => `${declared} that name the argument ${argument} twice`)
  );
  return problems;
};

interface LookupTool {
  readonly name: string;
  readonly kind?: string | undefined;
  readonly fingerprint?: string | undefined;
}

export const mcpContainerLookupProblemsOf = (
  catalogId: string,
  tools: readonly LookupTool[],
  tool: GrantedTool
) =>
  Object.entries(tool.grantBounds ?? {}).flatMap(([argument, bound]) => {
    if (bound.kind !== "container" || bound.lookup === undefined) {
      return [];
    }
    const read = tools.find(({ name }) => name === bound.lookup?.tool);
    return read?.kind === "read" && read.fingerprint !== undefined
      ? []
      : [
          `${catalogId} declares a container lookup for ${argument} of ${tool.name} with ${bound.lookup.tool}, which is not a pinned read tool`,
        ];
  });

export type McpOutcomeResult = "confirmed" | "failed" | "unconfirmed";

export interface McpEffectResult extends McpResultContent {
  readonly isError: boolean;
}

export const mcpOutcomeResultOf = (
  outcome: McpOutcome | undefined,
  { isError, ...result }: McpEffectResult
): McpOutcomeResult => {
  if (isError) {
    return "failed";
  }
  if (outcome === undefined) {
    return "unconfirmed";
  }
  if ("confirmedWithoutError" in outcome) {
    return "confirmed";
  }
  const content = mcpResultObjectOf(result);
  if (Option.isNone(content)) {
    return "unconfirmed";
  }
  const failure =
    outcome.failure === undefined
      ? undefined
      : mcpValueAt(content.value, outcome.failure);
  if (failure !== undefined && failure !== null && failure !== false) {
    return "failed";
  }
  return mcpResultIdsAt(content.value, outcome.confirmedId) === undefined
    ? "unconfirmed"
    : "confirmed";
};
