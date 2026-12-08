import { Predicate, Schema } from "effect";

import type { CallClass } from "../approval/call-class.ts";

const NonEmptyTextSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1))
);

const McpTextRuleSchema = Schema.Struct({
  pattern: NonEmptyTextSchema,
  under: Schema.optionalKey(NonEmptyTextSchema),
});

type McpTextRule = typeof McpTextRuleSchema.Type;

export const McpCallScopeSchema = Schema.TaggedUnion({
  Always: {},
  WhenSet: { argument: NonEmptyTextSchema },
  WhenAnySet: { arguments: Schema.NonEmptyArray(NonEmptyTextSchema) },
  WhenTextMatches: {
    rules: Schema.Array(McpTextRuleSchema).pipe(
      Schema.check(Schema.isMinLength(1))
    ),
  },
});

export type McpCallScope = typeof McpCallScopeSchema.Type;

export const mcpAlwaysAskFields = {
  deletion: Schema.optionalKey(McpCallScopeSchema),
  send: Schema.optionalKey(McpCallScopeSchema),
  permissionChange: Schema.optionalKey(McpCallScopeSchema),
  payment: Schema.optionalKey(McpCallScopeSchema),
};

export type McpAlwaysAskMarks = {
  readonly [Mark in keyof typeof mcpAlwaysAskFields]?: McpCallScope;
};

const valuesNamed = (value: unknown, name: string): readonly unknown[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item) => valuesNamed(item, name));
  }
  return Predicate.isObject(value)
    ? Object.entries(value).flatMap(([key, item]) =>
        key === name ? [item] : valuesNamed(item, name)
      )
    : [];
};

const textsIn = (value: unknown): readonly string[] => {
  if (Predicate.isString(value)) {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap(textsIn);
  }
  return Predicate.isObject(value) ? Object.values(value).flatMap(textsIn) : [];
};

const textRuleMatches = ({ pattern, under }: McpTextRule, args: unknown) => {
  const expression = new RegExp(pattern, "iu");
  return textsIn(under === undefined ? args : valuesNamed(args, under)).some(
    (text) => expression.test(text)
  );
};

const isSet = (args: unknown, argument: string) =>
  valuesNamed(args, argument).some((value) => value !== false);

const coversCall = (scope: McpCallScope | undefined, args: unknown) => {
  if (scope === undefined) {
    return false;
  }
  switch (scope._tag) {
    case "Always": {
      return true;
    }
    case "WhenSet": {
      return isSet(args, scope.argument);
    }
    case "WhenAnySet": {
      return scope.arguments.some((argument) => isSet(args, argument));
    }
    case "WhenTextMatches": {
      return scope.rules.some((rule) => textRuleMatches(rule, args));
    }
    default: {
      return scope satisfies never;
    }
  }
};

const coversAnyOf = (
  scopes: readonly (McpCallScope | undefined)[],
  args: unknown
) => scopes.some((scope) => coversCall(scope, args));

export const mcpMarkedCallClassOf = (
  { deletion, send, permissionChange, payment }: McpAlwaysAskMarks,
  args: unknown
): Extract<CallClass, "AlwaysAsk" | "Lasting"> | undefined => {
  if (coversAnyOf([payment, permissionChange], args)) {
    return "AlwaysAsk";
  }
  return coversAnyOf([deletion, send], args) ? "Lasting" : undefined;
};

export const mcpCallAlwaysAsks = (marks: McpAlwaysAskMarks, args: unknown) =>
  mcpMarkedCallClassOf(marks, args) !== undefined;
