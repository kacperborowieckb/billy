import type { ShownServerQuestion } from "../channels/channel.ts";
import { quotedServiceText } from "./mcp-line-text.ts";
import { maxListedLabelCharacters } from "./mcp-server-form.ts";
import type { ServerQuestion } from "./mcp-server-question.ts";

const maxQuestionCharacters = 600;

const maxButtonLabelCharacters = 32;

const markdownLinks = /!?\[(?<text>[^\]]*)\]\([^)]*\)/gu;

const markdownLineMarks = /^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gmu;

const markdownInlineMarks = /\*\*|__|~~|[`*_]/gu;

export const plainTextOfMarkdown = (markdown: string) =>
  markdown
    .replaceAll(markdownLinks, "$<text>")
    .replaceAll(markdownLineMarks, "")
    .replaceAll(markdownInlineMarks, "");

export const serverQuestionLineOf = (serviceName: string, message: string) => {
  const quoted = quotedServiceText(
    plainTextOfMarkdown(message),
    maxQuestionCharacters
  );
  return quoted === undefined
    ? `${serviceName} asks you to choose.`
    : `${serviceName} asks: ${quoted}`;
};

export const serverChoiceLabelOf = (label: string) => {
  const quoted = quotedServiceText(label, maxButtonLabelCharacters);
  return quoted === undefined ? "?" : quoted.slice(1, -1);
};

export const declineLabel = "Decline";

const looksAlike = (labels: readonly string[]) => {
  const keys = labels.map((label) => label.toLowerCase());
  return (
    new Set(keys).size !== keys.length ||
    keys.includes(declineLabel.toLowerCase())
  );
};

const listedLabelOf = (label: string, index: number) =>
  `${index + 1}. ${quotedServiceText(label, maxListedLabelCharacters) ?? "?"}`;

export const shownServerQuestionOf = ({
  serviceName,
  form,
}: Pick<ServerQuestion, "serviceName" | "form">): ShownServerQuestion => {
  const line = serverQuestionLineOf(serviceName, form.message);
  const labels = form.choices.map(({ label }) => serverChoiceLabelOf(label));
  if (!looksAlike(labels)) {
    return { line, choiceLabels: labels };
  }
  return {
    line: [
      line,
      ...form.choices.map(({ label }, index) => listedLabelOf(label, index)),
    ].join("\n"),
    choiceLabels: labels.map((label, index) => `${index + 1}. ${label}`),
  };
};
