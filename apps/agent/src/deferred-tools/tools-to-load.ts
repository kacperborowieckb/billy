import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { abilityGroups } from "../model-gateway/tool-ability.ts";
import { scoredMatches } from "../model-gateway/tool-search.ts";
import type { LoadedTools, LoadWay } from "./loaded-tools.ts";

const maxKeywordMatches = 5;

const minKeywordLength = 3;

export type LoadableTools = Readonly<
  Record<string, Pick<AgentTool, "description" | "ability" | "deferred">>
>;

interface ListedTool {
  readonly name: string;
  readonly description: string;
  readonly group: string;
  readonly hint: string;
  readonly deferred: boolean;
}

interface FoundTool {
  readonly tool: ListedTool;
  readonly by: LoadWay;
}

const listedToolsOf = (tools: LoadableTools): readonly ListedTool[] =>
  Object.entries(tools).map(([name, { description, ability, deferred }]) => ({
    name,
    description,
    group: ability?.group ?? "",
    hint: ability?.hint ?? "",
    deferred: deferred === true,
  }));

const foundBy = (
  by: LoadWay,
  tools: readonly ListedTool[]
): readonly FoundTool[] => tools.map((tool) => ({ tool, by }));

const keywordMatchesOf = (text: string, tools: readonly ListedTool[]) => {
  const matches = scoredMatches(text, tools, {
    searchedTextsOf: ({ name, group, hint, description }) => [
      `${name} ${group} ${hint}`,
      description,
    ],
    minWordLength: minKeywordLength,
  })
    .filter(({ score }) => score > 0)
    .map(({ tool }) => tool);
  return [
    ...matches.filter(({ deferred }) => deferred).slice(0, maxKeywordMatches),
    ...matches.filter(({ deferred }) => !deferred).slice(0, maxKeywordMatches),
  ];
};

const foundToolsOf =
  (tools: readonly ListedTool[]) =>
  (requested: string): readonly FoundTool[] => {
    const word = requested.trim();
    const named = tools.filter(({ name }) => name === word);
    if (named.length > 0) {
      return foundBy("name", named);
    }
    const grouped = tools.filter(
      ({ group }) => group !== "" && group.toLowerCase() === word.toLowerCase()
    );
    return grouped.length > 0
      ? foundBy("group", grouped)
      : foundBy("keyword", keywordMatchesOf(word, tools));
  };

const firstOfEachTool = (found: readonly FoundTool[]) =>
  found.filter(
    ({ tool }, index) =>
      found.findIndex((other) => other.tool.name === tool.name) === index
  );

const groupsWithDeferredTools = (tools: readonly ListedTool[]) =>
  abilityGroups.filter((name) =>
    tools.some(({ group, deferred }) => deferred && group === name)
  );

export const toolsToLoad = (
  tools: LoadableTools,
  requested: readonly string[]
): LoadedTools => {
  const listed = listedToolsOf(tools);
  const answers = requested.map(foundToolsOf(listed));
  const found = firstOfEachTool(answers.flat());
  const available = found.filter(({ tool }) => !tool.deferred);
  const noMatchCount = answers.filter((answer) => answer.length === 0).length;
  return {
    loaded: found
      .filter(({ tool }) => tool.deferred)
      .map(({ tool, by }) => ({ tool: tool.name, by })),
    ...(available.length === 0
      ? {}
      : { alreadyAvailable: available.map(({ tool }) => tool.name) }),
    ...(noMatchCount === 0
      ? {}
      : { noMatchCount, groups: groupsWithDeferredTools(listed) }),
  };
};
