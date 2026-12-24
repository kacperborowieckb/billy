const imagePattern =
  /!\[(?<alt>(?:\\.|[^\\[\]]|\[[^\\[\]]*\])*)\]\((?:<[^<>\n]*>|(?:\\.|[^\\()\s]|\([^\\()\s]*\))*)(?:\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))?\s*\)/gu;

export const withImagesAsAltText = (markdown: string) =>
  markdown.replaceAll(imagePattern, "$<alt>");
