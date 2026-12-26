import { Option, Schema } from "effect";

import { settingsToolName } from "../src/settings/settings-names.ts";
import { fakeNextCheck, fakeNextCheckPrefix } from "./fake-follow-up.ts";
import { fakeOfferMessage, fakeOfferPrefix } from "./fake-offer.ts";
import { fakeProposalMessage, fakeProposalPrefix } from "./fake-proposal.ts";
import { nextLocalMinute } from "./fake-schedule.ts";

export const fakeBriefMoveMessageText = "brief soon";

export const fakeBriefPrefix = "Brief: ";

const briefSettings: Readonly<Record<string, Record<string, unknown>>> = {
  "brief off": { brief: "off" },
  "brief on": { brief: "on" },
  "brief now": { extraBriefAt: "now" },
};

const ShownBriefSchema = Schema.Struct({
  brief: Schema.Literals(["on", "off"]),
  next: Schema.optionalKey(Schema.String),
});

const BriefSettingResultSchema = Schema.fromJsonString(
  Schema.Union([
    ShownBriefSchema,
    Schema.Struct({
      extraBrief: Schema.String,
      dailyBrief: ShownBriefSchema,
    }),
  ])
);

const decodeBriefSetting = Schema.decodeUnknownOption(BriefSettingResultSchema);

const toolCall = (id: string, name: string, input: unknown) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

export const isFakeBriefMove = (ownerText: string) =>
  ownerText === fakeBriefMoveMessageText || ownerText in briefSettings;

const shownBriefText = ({ brief, next }: typeof ShownBriefSchema.Type) =>
  next === undefined ? `Brief is ${brief}` : `Brief moved to ${next}`;

const nextMinuteRepeat = (systemText: string) => ({
  briefRepeat: {
    _tag: "Daily",
    time: Option.getOrElse(nextLocalMinute(systemText), () => "").slice(-5),
  },
});

export const fakeBriefMoveMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (toolResult === undefined) {
    return toolCall("call-brief-change-1", settingsToolName, {
      op: "brief",
      ...(briefSettings[ownerText] ?? nextMinuteRepeat(systemText)),
    });
  }
  return {
    role: "assistant",
    content: Option.match(decodeBriefSetting(toolResult), {
      onNone: () => "Sorry, I could not change the Brief.",
      onSome: (result) =>
        "extraBrief" in result
          ? `Extra Brief at ${result.extraBrief}. ${shownBriefText(result.dailyBrief)}`
          : shownBriefText(result),
    }),
  };
};

const expiredApprovalLine = /^- \S+: (?<tool>.+), expired /u;

const openLoopsHeading = "The Open Loops in reach (";

const openLoopLinesOf = (systemText: string) => {
  const headingIndex = systemText.indexOf(openLoopsHeading);
  if (headingIndex === -1) {
    return [];
  }
  const [, ...lines] = systemText.slice(headingIndex).split("\n");
  const blankLineIndex = lines.indexOf("");
  const section =
    blankLineIndex === -1 ? lines : lines.slice(0, blankLineIndex);
  return section.filter((line) => /^- \S+ \(/u.test(line));
};

const briefSummaryOf = (systemText: string, openLoopCount: number) => {
  const expiredTools = systemText
    .split("\n")
    .flatMap((line) => expiredApprovalLine.exec(line)?.groups?.["tool"] ?? []);
  return [
    `${fakeBriefPrefix}${openLoopCount} open Open Loops`,
    ...(expiredTools.length === 0
      ? []
      : [`expired Approvals: ${expiredTools.join(", ")}`]),
  ].join(", ");
};

export const fakeBriefMessage = (
  systemText: string,
  toolResult: string | undefined
) => {
  const openLoops = openLoopLinesOf(systemText);
  const offering = openLoops.find((line) => line.includes(fakeOfferPrefix));
  if (offering !== undefined) {
    return fakeOfferMessage(
      offering.slice(offering.indexOf(fakeOfferPrefix)),
      toolResult,
      systemText
    );
  }
  const checking = openLoops.find((line) => line.includes(fakeNextCheckPrefix));
  if (checking !== undefined) {
    return fakeNextCheck(checking, toolResult);
  }
  const proposing = openLoops.find((line) => line.includes(fakeProposalPrefix));
  return proposing === undefined
    ? {
        role: "assistant",
        content: briefSummaryOf(systemText, openLoops.length),
      }
    : fakeProposalMessage(
        proposing.slice(proposing.indexOf(fakeProposalPrefix)),
        toolResult
      );
};
