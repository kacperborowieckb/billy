import { approvalButtonLabels } from "@repo/contracts/approval";

import type { ShownServerQuestion } from "../channels/channel.ts";
import { quotedServiceText } from "./mcp-line-text.ts";
import { listedLabelOf } from "./mcp-server-form.ts";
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

const maxServiceNameCharacters = 64;

const unquotedTextOf = (text: string, maxCharacters: number) => {
  const quoted = quotedServiceText(text, maxCharacters);
  return quoted === undefined ? "?" : quoted.slice(1, -1);
};

export const shownServiceNameOf = (serviceName: string) =>
  unquotedTextOf(serviceName, maxServiceNameCharacters);

export const serverQuestionLineOf = (serviceName: string, message: string) => {
  const name = shownServiceNameOf(serviceName);
  const quoted = quotedServiceText(
    plainTextOfMarkdown(message),
    maxQuestionCharacters
  );
  return quoted === undefined
    ? `${name} asks you to choose.`
    : `${name} asks: ${quoted}`;
};

export const serverChoiceLabelOf = (label: string) =>
  unquotedTextOf(label, maxButtonLabelCharacters);

const isCut = (label: string) => [...label].length > maxButtonLabelCharacters;

export const declineLabel = approvalButtonLabels.decline;

const looksAlike = (labels: readonly string[]) => {
  const keys = labels.map((label) => label.toLowerCase());
  return (
    new Set(keys).size !== keys.length ||
    keys.includes(declineLabel.toLowerCase())
  );
};

const numberedLabelOf = (label: string, index: number) =>
  `${index + 1}. ${listedLabelOf(label)}`;

export const shownServerQuestionOf = ({
  serviceName,
  form,
}: Pick<ServerQuestion, "serviceName" | "form">): ShownServerQuestion => {
  const line = serverQuestionLineOf(serviceName, form.message);
  const labels = form.choices.map(({ label }) => serverChoiceLabelOf(label));
  if (!looksAlike(labels) && !form.choices.some(({ label }) => isCut(label))) {
    return { line, choiceLabels: labels };
  }
  return {
    line: [
      line,
      ...form.choices.map(({ label }, index) => numberedLabelOf(label, index)),
    ].join("\n"),
    choiceLabels: labels.map((label, index) => `${index + 1}. ${label}`),
  };
};

export const maxServerQuestionLineLength = 2000;

export const fitsOneMessage = ({ line }: ShownServerQuestion) =>
  line.length <= maxServerQuestionLineLength;
