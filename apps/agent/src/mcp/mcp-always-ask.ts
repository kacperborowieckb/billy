import { Predicate, Schema } from "effect";

const NonEmptyTextSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1))
);

export const McpCallScopeSchema = Schema.TaggedUnion({
  Always: {},
  WhenSet: { argument: NonEmptyTextSchema },
  WhenTextHolds: {
    markers: Schema.Array(NonEmptyTextSchema).pipe(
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

const holdsText = (value: unknown, markers: readonly string[]): boolean => {
  if (typeof value === "string") {
    const text = value.toLowerCase();
    return markers.some((marker) => text.includes(marker.toLowerCase()));
  }
  if (Array.isArray(value)) {
    return value.some((item) => holdsText(item, markers));
  }
  return (
    Predicate.isObject(value) &&
    Object.values(value).some((item) => holdsText(item, markers))
  );
};

const coversCall = (scope: McpCallScope | undefined, args: unknown) => {
  if (scope === undefined) {
    return false;
  }
  switch (scope._tag) {
    case "Always": {
      return true;
    }
    case "WhenSet": {
      return setsArgument(args, scope.argument);
    }
    case "WhenTextHolds": {
      return holdsText(args, scope.markers);
    }
    default: {
      return scope satisfies never;
    }
  }
};

export const mcpCallAlwaysAsks = (
  { deletion, send, permissionChange, payment }: McpAlwaysAskMarks,
  args: unknown
) =>
  [deletion, send, permissionChange, payment].some((scope) =>
    coversCall(scope, args)
  );
