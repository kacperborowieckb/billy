import { Option, Schema } from "effect";

import { fakeNextCheck, fakeNextCheckPrefix } from "./fake-follow-up.ts";
import { fakeOfferMessage, fakeOfferPrefix } from "./fake-offer.ts";
import { fakeProposalMessage, fakeProposalPrefix } from "./fake-proposal.ts";
import { nextLocalMinute } from "./fake-schedule.ts";

export const fakeBriefMoveMessageText = "brief soon";

export const fakeBriefPrefix = "Brief: ";

const ListedSchedulesSchema = Schema.fromJsonString(
  Schema.Struct({
    schedules: Schema.Array(
      Schema.Struct({
        scheduleId: Schema.String,
        setBy: Schema.String,
        openLoopIds: Schema.Array(Schema.String),
        action: Schema.Struct({ prompt: Schema.optionalKey(Schema.String) }),
      })
    ),
  })
);

const MovedScheduleSchema = Schema.fromJsonString(
  Schema.Struct({ due: Schema.String })
);

const decodeListed = Schema.decodeUnknownOption(ListedSchedulesSchema);
const decodeMoved = Schema.decodeUnknownOption(MovedScheduleSchema);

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
  ownerText === fakeBriefMoveMessageText;

export const fakeBriefMoveMessage = (
  toolResult: string | undefined,
  systemText: string
) => {
  if (toolResult === undefined) {
    return toolCall("call-brief-list-1", "list_schedules", {});
  }
  const brief = decodeListed(toolResult).pipe(
    Option.flatMapNullishOr(({ schedules }) =>
      schedules.find(
        ({ setBy, openLoopIds }) =>
          setBy === "agent" && openLoopIds.length === 0
      )
    )
  );
  if (Option.isSome(brief)) {
    const time = Option.getOrElse(nextLocalMinute(systemText), () => "");
    return toolCall("call-brief-change-1", "change_schedule", {
      scheduleId: brief.value.scheduleId,
      repeat: { _tag: "Daily", time: time.slice(-5) },
    });
  }
  const moved = decodeMoved(toolResult);
  return {
    role: "assistant",
    content: Option.isSome(moved)
      ? `Brief moved to ${moved.value.due}`
      : "Sorry, I could not move the Brief.",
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
