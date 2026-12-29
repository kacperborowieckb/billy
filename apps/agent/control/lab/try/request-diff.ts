import type { Moment } from "../../../src/lab/lab-run-schema.ts";
import type { ToolDefinition } from "../../../src/model-gateway/tool-definition-schema.ts";
import { textDiffOf } from "./text-diff.ts";

const toolText = ({ description, inputSchema, deferred }: ToolDefinition) =>
  [
    `loads: ${deferred === true ? "on demand" : "at once"}`,
    "description:",
    description,
    "input fields:",
    JSON.stringify(inputSchema, undefined, 2),
  ].join("\n");

const toolTextsOf = ({ toolDefinitions }: Moment) =>
  new Map(
    (toolDefinitions.content ?? []).map((tool) => [tool.name, toolText(tool)])
  );

export const requestDiffOf = (old: Moment, next: Moment) => {
  const oldTools = toolTextsOf(old);
  const nextTools = toolTextsOf(next);
  const toolNames = new Set([...oldTools.keys(), ...nextTools.keys()]);
  return [
    textDiffOf("model", old.modelId, next.modelId),
    textDiffOf(
      "reasoning effort",
      old.reasoningEffort ?? "",
      next.reasoningEffort ?? ""
    ),
    textDiffOf(
      "system text",
      old.system.content ?? "",
      next.system.content ?? ""
    ),
    ...[...toolNames].map((name) =>
      textDiffOf(
        `tool ${name}`,
        oldTools.get(name) ?? "",
        nextTools.get(name) ?? ""
      )
    ),
  ]
    .filter((diff) => diff !== "")
    .join("\n");
};
