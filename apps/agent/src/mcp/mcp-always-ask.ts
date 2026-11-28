import { Predicate, Schema } from "effect";

const ArgumentNameSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1))
);

export const McpCallScopeSchema = Schema.TaggedUnion({
  Always: {},
  WhenSet: { argument: ArgumentNameSchema },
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

const setsArgument = (value: unknown, argument: string): boolean => {
  if (Array.isArray(value)) {
    return value.some((item) => setsArgument(item, argument));
  }
  return (
    Predicate.isObject(value) &&
    Object.entries(value).some(
      ([name, item]) =>
        (name === argument && item !== false) || setsArgument(item, argument)
    )
  );
};

const coversCall = (scope: McpCallScope | undefined, args: unknown) => {
  if (scope === undefined) {
    return false;
  }
  return scope._tag === "Always" || setsArgument(args, scope.argument);
};

export const mcpCallAlwaysAsks = (
  { deletion, send, permissionChange, payment }: McpAlwaysAskMarks,
  args: unknown
) =>
  [deletion, send, permissionChange, payment].some((scope) =>
    coversCall(scope, args)
  );
