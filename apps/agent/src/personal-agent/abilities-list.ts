import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { abilityGroups } from "../model-gateway/tool-ability.ts";
import type { AbilityGroup } from "../model-gateway/tool-ability.ts";

const abilitiesListOpening =
  "What you can do. When the Owner asks what you can do, answer from this list and from your tools, never from your earlier replies. Your abilities grow over time, so an earlier reply that says you cannot do something may be out of date.";

const toolLinesOf = (tools: AgentTools, group: AbilityGroup) =>
  Object.entries(tools).flatMap(([name, { ability }]) =>
    ability?.group === group ? [`- ${name}: ${ability.hint}`] : []
  );

export const abilitiesListOf = (tools: AgentTools) =>
  [
    abilitiesListOpening,
    ...abilityGroups.flatMap((group) => {
      const lines = toolLinesOf(tools, group);
      return lines.length === 0 ? [] : [`${group}:`, ...lines];
    }),
  ].join("\n");
