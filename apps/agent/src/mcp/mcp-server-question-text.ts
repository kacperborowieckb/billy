import type { ShownServerQuestion } from "../channels/channel.ts";
import { quotedServiceText } from "./mcp-line-text.ts";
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

export const shownServerQuestionOf = ({
  serviceName,
  form,
}: Pick<ServerQuestion, "serviceName" | "form">): ShownServerQuestion => ({
  line: serverQuestionLineOf(serviceName, form.message),
  choiceLabels: form.choices.map(({ label }) => serverChoiceLabelOf(label)),
});
