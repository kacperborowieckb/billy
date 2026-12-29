import type { Moment } from "../../../src/lab/lab-run-schema.ts";
import type {
  InexactPart,
  MarkedPart,
  Variant,
} from "../../../src/lab/try-schema.ts";

const toolsOf = ({ toolDefinitions }: Moment) => toolDefinitions.content ?? [];

export const withVariant = (moment: Moment, variant: Variant): Moment => {
  const changed = new Map(
    variant.changedTools.map((tool) => [tool.name, tool])
  );
  const added = new Map(variant.addedTools.map((tool) => [tool.name, tool]));
  const removed = new Set(variant.removedTools);
  const tools = [
    ...toolsOf(moment)
      .filter(({ name }) => !removed.has(name) && !added.has(name))
      .map((tool) => changed.get(tool.name) ?? tool),
    ...added.values(),
  ];
  return {
    ...moment,
    modelId: variant.modelId ?? moment.modelId,
    reasoningEffort: variant.reasoningEffort ?? moment.reasoningEffort,
    system: {
      ...moment.system,
      content: variant.system ?? moment.system.content,
    },
    toolDefinitions: { ...moment.toolDefinitions, content: tools },
  };
};

export const inexactPartsOf = ({
  system,
  toolDefinitions,
  messages,
}: Moment): readonly InexactPart[] => {
  const parts: readonly (readonly [MarkedPart, Moment["system"]["marks"]])[] = [
    ["system", system.marks],
    ["tools", toolDefinitions.marks],
    ["messages", [...new Set(messages.flatMap(({ marks }) => marks))]],
  ];
  return parts.flatMap(([part, marks]) =>
    marks.map((mark) => ({ part, mark }))
  );
};
