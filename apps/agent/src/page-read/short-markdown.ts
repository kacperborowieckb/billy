const imagePattern =
  /!\[(?<alt>(?:\\.|[^\\[\]]|\[[^\\[\]]*\])*)\]\((?:<[^<>\n]*>|(?:\\.|[^\\()\s]|\([^\\()\s]*\))*)(?:\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))?\s*\)/gu;

export const withImagesAsAltText = (markdown: string) =>
  markdown.replaceAll(imagePattern, "$<alt>");

const frontMatterPattern = /^---\n[\s\S]*?\n---(?:\n|$)/u;

const linkTargetPattern = /\]\((?:[^()\s]|\([^()\s]*\))*\)/gu;

export const visibleTextOf = (markdown: string) =>
  withImagesAsAltText(markdown.replace(frontMatterPattern, ""))
    .replaceAll(linkTargetPattern, "]")
    .trim();
