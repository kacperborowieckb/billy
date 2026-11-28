import { Schema } from "effect";

const ArgumentNameSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1))
);

export const McpArgumentRequirementSchema = Schema.Struct({
  selector: ArgumentNameSchema,
  requiredFor: Schema.Record(Schema.String, ArgumentNameSchema),
});

export type McpArgumentRequirement = typeof McpArgumentRequirementSchema.Type;

export const missingMcpArgumentOf = (
  requirement: McpArgumentRequirement | undefined,
  args: Readonly<Record<string, unknown>>
) => {
  if (requirement === undefined) {
    return;
  }
  const { selector, requiredFor } = requirement;
  const selected = args[selector];
  if (typeof selected !== "string" || !Object.hasOwn(requiredFor, selected)) {
    return;
  }
  const argument = requiredFor[selected];
  return argument === undefined || Object.hasOwn(args, argument)
    ? undefined
    : { selector, selected, argument };
};
