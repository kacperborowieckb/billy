export interface ScoredTool<Tool> {
  readonly tool: Tool;
  readonly score: number;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((word) => word.length >= 2);

const exactNameScore = 1000;

const wordScoreOf = (
  queryWords: readonly string[],
  texts: readonly string[]
) => {
  const searched = texts.map((text) => text.toLowerCase());
  return queryWords.reduce(
    (score, word) =>
      score + searched.filter((text) => text.includes(word)).length,
    0
  );
};

export const scoredMatches = <Tool extends { readonly name: string }>(
  query: string,
  tools: readonly Tool[],
  searchedTextsOf: (tool: Tool) => readonly string[]
): readonly ScoredTool<Tool>[] => {
  const queryWords = words(query);
  const exactName = query.trim().toLowerCase();
  return tools
    .map((tool) => ({
      tool,
      score:
        wordScoreOf(queryWords, searchedTextsOf(tool)) +
        (tool.name.toLowerCase() === exactName ? exactNameScore : 0),
    }))
    .filter(({ score }) => queryWords.length === 0 || score > 0)
    .toSorted((left, right) => right.score - left.score);
};
