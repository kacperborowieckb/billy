import { Option, Schema } from "effect";

import { learnStyleToolName } from "../src/style-writer/learn-style-tool-name.ts";
import { StyleLearningOutputSchema } from "../src/style-writer/style-learning-output.ts";
import type { StyleLearningOutput } from "../src/style-writer/style-learning-output.ts";

export const fakeLearnPrefix = "learn: ";
export const fakeStatedRulePrefix = "rule: ";
export const fakeForgetRulePrefix = "forget rule: ";
export const fakeRulesQuestion = "rules?";

const profileLine =
  /^- (?<entryId>\S+) \((?<kind>\w+), source (?<source>\w+)\): (?<text>.+)$/gmu;

const decodeOutput = Schema.decodeUnknownOption(
  Schema.fromJsonString(StyleLearningOutputSchema)
);

const signalPrefixes = [
  fakeLearnPrefix,
  fakeStatedRulePrefix,
  fakeForgetRulePrefix,
];

export const isFakeStyleRuleMessage = (ownerText: string) =>
  signalPrefixes.some((prefix) => ownerText.startsWith(prefix)) ||
  ownerText === fakeRulesQuestion;

const styleRulesIn = (systemText: string) =>
  [...systemText.matchAll(profileLine)]
    .map(({ groups }) => ({
      kind: groups?.["kind"] ?? "",
      source: groups?.["source"] ?? "",
      text: groups?.["text"] ?? "",
    }))
    .filter(({ kind }) => kind === "style_rule");

const said = (content: string) => ({ role: "assistant", content });

const signalCall = {
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: "call-style-rule-1",
      type: "function",
      function: { name: learnStyleToolName, arguments: "{}" },
    },
  ],
};

const savedText = (output: StyleLearningOutput) => {
  if (output.status === "not_saved") {
    return `Not saved: ${output.cause}`;
  }
  if (output.status !== "saved") {
    return "No change of the rules";
  }
  return output.changes
    .map(
      ({ change, source, text }) => `Rule ${change} (source ${source}): ${text}`
    )
    .join("; ");
};

export const fakeStyleRuleMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (ownerText === fakeRulesQuestion) {
    const entries = styleRulesIn(systemText).map(
      ({ source, text }) => `${text} (source ${source})`
    );
    return said(`Rules: ${entries.join("; ") || "none"}`);
  }
  if (toolResult === undefined) {
    return signalCall;
  }
  return said(
    Option.match(decodeOutput(toolResult), {
      onNone: () => `Not saved: ${toolResult}`,
      onSome: savedText,
    })
  );
};
