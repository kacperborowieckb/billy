import { Option, Schema } from "effect";

export const fakeLearnPrefix = "learn: ";
export const fakeForgetRulePrefix = "forget rule: ";
export const fakeRulesQuestion = "rules?";

const profileLine =
  /^- (?<entryId>\S+) \((?<kind>\w+), source (?<source>\w+)\): (?<text>.+)$/gmu;

const AddedEntrySchema = Schema.fromJsonString(
  Schema.Struct({ source: Schema.String, text: Schema.String })
);

const RemovedEntrySchema = Schema.fromJsonString(
  Schema.Struct({ removed: Schema.Boolean })
);

const decodeAddedEntry = Schema.decodeUnknownOption(AddedEntrySchema);

const decodeRemovedEntry = Schema.decodeUnknownOption(RemovedEntrySchema);

export const isFakeStyleRuleMessage = (ownerText: string) =>
  ownerText.startsWith(fakeLearnPrefix) ||
  ownerText.startsWith(fakeForgetRulePrefix) ||
  ownerText === fakeRulesQuestion;

const profileEntriesIn = (systemText: string) =>
  [...systemText.matchAll(profileLine)].map(({ groups }) => ({
    entryId: groups?.["entryId"] ?? "",
    source: groups?.["source"] ?? "",
    text: groups?.["text"] ?? "",
  }));

const said = (content: string) => ({ role: "assistant", content });

const profileCall = (input: Record<string, string>) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: "call-style-rule-1",
      type: "function",
      function: {
        name: "update_profile",
        arguments: JSON.stringify(input),
      },
    },
  ],
});

const learned = (toolResult: string) =>
  said(
    Option.match(decodeAddedEntry(toolResult), {
      onNone: () => `Not learned: ${toolResult}`,
      onSome: ({ source, text }) => `Learned (source ${source}): ${text}`,
    })
  );

const forgotten = (toolResult: string) =>
  said(
    Option.isSome(decodeRemovedEntry(toolResult))
      ? "Removed the rule"
      : `Not removed: ${toolResult}`
  );

export const fakeStyleRuleMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (ownerText === fakeRulesQuestion) {
    const entries = profileEntriesIn(systemText).map(
      ({ source, text }) => `${text} (source ${source})`
    );
    return said(`Rules: ${entries.join("; ") || "none"}`);
  }
  if (ownerText.startsWith(fakeLearnPrefix)) {
    return toolResult === undefined
      ? profileCall({
          action: "add",
          kind: "style_rule",
          source: "agent",
          text: ownerText.slice(fakeLearnPrefix.length),
        })
      : learned(toolResult);
  }
  if (toolResult !== undefined) {
    return forgotten(toolResult);
  }
  const wanted = ownerText.slice(fakeForgetRulePrefix.length);
  const entry = profileEntriesIn(systemText).find(
    ({ text }) => text === wanted
  );
  return entry === undefined
    ? said(`No rule: ${wanted}`)
    : profileCall({ action: "remove", entryId: entry.entryId });
};
