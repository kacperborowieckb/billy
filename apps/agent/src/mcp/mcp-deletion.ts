import { Predicate, Schema } from "effect";

const ArgumentNameSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1))
);

export const McpDeletionSchema = Schema.TaggedUnion({
  Always: {},
  WhenSet: { argument: ArgumentNameSchema },
});

export type McpDeletion = typeof McpDeletionSchema.Type;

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

export const isMcpDeletion = (
  deletion: McpDeletion | undefined,
  args: unknown
) => {
  if (deletion === undefined) {
    return false;
  }
  return deletion._tag === "Always" || setsArgument(args, deletion.argument);
};
