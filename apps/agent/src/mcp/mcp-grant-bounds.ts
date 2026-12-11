import { Option, Predicate, Schema } from "effect";

import type { McpPinnedDefinitionSchema } from "./mcp-inverse.ts";

const fieldNamePattern = /^[A-Za-z][A-Za-z0-9_]{0,31}$/u;
const maxLabelLength = 32;

const McpFieldNameSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(fieldNamePattern))
);

const BoundLabelSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1), Schema.isMaxLength(maxLabelLength))
);

export const McpGrantBoundSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("exactValues"),
    label: BoundLabelSchema,
    itemField: Schema.optionalKey(McpFieldNameSchema),
  }),
  Schema.Struct({
    kind: Schema.Literals(["numberRange", "container"]),
    label: BoundLabelSchema,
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

export const McpOutcomeSchema = Schema.Struct({
  confirmedId: Schema.NonEmptyArray(McpFieldNameSchema),
  failure: Schema.optionalKey(Schema.NonEmptyArray(McpFieldNameSchema)),
});

export type McpOutcome = typeof McpOutcomeSchema.Type;

interface GrantedTool {
  readonly name: string;
  readonly fingerprint?: string | undefined;
  readonly pinnedDefinition?: typeof McpPinnedDefinitionSchema.Type | undefined;
  readonly grantBounds?: McpGrantBounds | undefined;
  readonly outcome?: McpOutcome | undefined;
}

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

export type McpOutcomeResult = "confirmed" | "failed" | "unconfirmed";

const resultIdPattern = /^[A-Za-z0-9_@.:-]{1,256}$/u;

const ResultObjectSchema = Schema.Record(Schema.String, Schema.Unknown);

const decodeStructured = Schema.decodeUnknownOption(ResultObjectSchema);

const decodeText = Schema.decodeUnknownOption(
  Schema.fromJsonString(ResultObjectSchema)
);

const valueAt = (content: unknown, path: readonly string[]): unknown => {
  let value = content;
  for (const field of path) {
    if (!(Predicate.isObject(value) && Object.hasOwn(value, field))) {
      return undefined;
    }
    value = (value as Readonly<Record<string, unknown>>)[field];
  }
  return value;
};

const isResultId = (value: unknown) =>
  (Predicate.isString(value) && resultIdPattern.test(value)) ||
  (typeof value === "number" && Number.isSafeInteger(value));

export interface McpEffectResult {
  readonly isError: boolean;
  readonly text: string;
  readonly structured: unknown;
}

export const mcpOutcomeResultOf = (
  outcome: McpOutcome | undefined,
  { isError, text, structured }: McpEffectResult
): McpOutcomeResult => {
  if (isError) {
    return "failed";
  }
  if (outcome === undefined) {
    return "unconfirmed";
  }
  const content = decodeStructured(structured).pipe(
    Option.orElse(() => decodeText(text))
  );
  if (Option.isNone(content)) {
    return "unconfirmed";
  }
  const failure =
    outcome.failure === undefined
      ? undefined
      : valueAt(content.value, outcome.failure);
  if (failure !== undefined && failure !== null && failure !== false) {
    return "failed";
  }
  return isResultId(valueAt(content.value, outcome.confirmedId))
    ? "confirmed"
    : "unconfirmed";
};
