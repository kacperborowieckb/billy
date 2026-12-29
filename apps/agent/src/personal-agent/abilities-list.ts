import { loadToolsToolName } from "../deferred-tools/load-tools-names.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { abilityGroups } from "../model-gateway/tool-ability.ts";
import type {
  AbilityGroup,
  ToolAbility,
} from "../model-gateway/tool-ability.ts";

const abilitiesListOpening =
  "What you can do. When the Owner asks what you can do, answer from this list and from your tools, never from your earlier replies. Your abilities grow over time, so an earlier reply can be out of date.";

const loadRule = `You can call a tool at once when you have its definition. Load each other tool first with ${loadToolsToolName}: give the name of the tool, or the name of its group to load the whole group. This holds also for a tool that a rule below names. Before you say that you cannot do something, look for it in this list and load its tool. Do not load a tool that the Owner's request does not need.`;

const toolLinesOf = (tools: AgentTools, group: AbilityGroup) =>
  Object.entries(tools).flatMap(([name, { ability }]) =>
    ability?.group === group ? [`- ${name}: ${ability.hint}`] : []
  );

export const abilitiesListOf = (tools: AgentTools) =>
  [
    abilitiesListOpening,
    ...(toolNamed(tools, loadToolsToolName) === undefined ? [] : [loadRule]),
    ...abilityGroups.flatMap((group) => {
      const lines = toolLinesOf(tools, group);
      return lines.length === 0 ? [] : [`${group}:`, ...lines];
    }),
  ].join("\n");

const abilityLinePattern = /^- (?<name>[^\s:]+): (?<hint>.*)$/u;

export const abilitiesInText = (
  text: string
): ReadonlyMap<string, ToolAbility> => {
  const abilities = new Map<string, ToolAbility>();
  let group: AbilityGroup | undefined;
  for (const line of text.split("\n")) {
    const { name, hint } = abilityLinePattern.exec(line)?.groups ?? {};
    if (name === undefined || hint === undefined) {
      group = abilityGroups.find((listed) => line === `${listed}:`);
    } else if (group !== undefined) {
      abilities.set(name, { group, hint });
    }
  }
  return abilities;
};
