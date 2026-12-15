export interface ScoredTool<Tool> {
  readonly tool: Tool;
  readonly score: number;
}

interface ToolSearch<Tool> {
  readonly searchedTextsOf: (tool: Tool) => readonly string[];
  readonly minWordLength: number;
}

const wordsOf = (text: string, minLength: number) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((word) => word.length >= minLength);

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
  { searchedTextsOf, minWordLength }: ToolSearch<Tool>
): readonly ScoredTool<Tool>[] => {
  const queryWords = wordsOf(query, minWordLength);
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
