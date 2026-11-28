import { Schema } from "effect";

import { riskClasses } from "../approval/risk-class.ts";

export const McpSelectedRiskClassSchema = Schema.Struct({
  selector: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  classes: Schema.Record(Schema.String, Schema.Literals(riskClasses)),
});

export type McpSelectedRiskClass = typeof McpSelectedRiskClassSchema.Type;

export const selectedMcpRiskClassOf = (
  selection: McpSelectedRiskClass | undefined,
  args: Readonly<Record<string, unknown>>
) => {
  if (selection === undefined) {
    return;
  }
  const selected = args[selection.selector];
  return typeof selected === "string" &&
    Object.hasOwn(selection.classes, selected)
    ? selection.classes[selected]
    : undefined;
};
