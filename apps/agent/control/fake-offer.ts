import { Option, Schema } from "effect";

export const fakeOfferPrefix = "offer drop: ";
export const fakeProposalTapOpening =
  "The Owner tapped a button of your Proposal";
const unrunActionsText = "so they did not run";
export const fakeWithdrawalText = "withdraw offer";

const listedProposalId = /^- (?<id>[A-Za-z0-9_-]{12}) \(your Proposal/mu;

const ListedOpenLoopsSchema = Schema.fromJsonString(
  Schema.Struct({
    openLoops: Schema.Array(
      Schema.Struct({ noteId: Schema.String, text: Schema.String })
    ),
  })
);

const ClosedOpenLoopSchema = Schema.fromJsonString(
  Schema.Struct({
    text: Schema.String,
    openLoop: Schema.Struct({ state: Schema.String }),
  })
);

const decodeListed = Schema.decodeUnknownOption(ListedOpenLoopsSchema);
const decodeClosed = Schema.decodeUnknownOption(ClosedOpenLoopSchema);

const toolCall = (name: string, input: Record<string, unknown>) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-${name}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const say = (content: string) => ({ role: "assistant", content });

export const isFakeOffer = (ownerText: string) =>
  ownerText === fakeWithdrawalText ||
  ownerText.startsWith(fakeOfferPrefix) ||
  ownerText.startsWith(fakeProposalTapOpening);

const fakeTapAnswer = (ownerText: string, toolResult: string | undefined) => {
  const closed = decodeClosed(toolResult);
  const answer = Option.isSome(closed)
    ? `Tapped: ${closed.value.openLoop.state} ${closed.value.text}`
    : "Tapped, but it was not closed.";
  return say(
    ownerText.includes(unrunActionsText)
      ? `${answer} Some actions did not run.`
      : answer
  );
};

type ListedOpenLoop = (typeof ListedOpenLoopsSchema.Type)["openLoops"][number];

const fakeProposalOf = (openLoops: readonly ListedOpenLoop[]) =>
  toolCall("make_proposal", {
    choices: [
      {
        name:
          openLoops.length === 1 ? "Drop it" : `Drop all ${openLoops.length}`,
        actions: openLoops.map(({ noteId }) => ({
          tool: "close_open_loop",
          input: { noteId, reason: "dropped" },
        })),
      },
    ],
  });

const fakeWithdrawal = (
  toolResult: string | undefined,
  instructionsAndContext: string
) => {
  if (toolResult !== undefined) {
    return say(`Withdrawal result: ${toolResult}`);
  }
  const pendingApprovalId = listedProposalId.exec(instructionsAndContext)
    ?.groups?.["id"];
  return pendingApprovalId === undefined
    ? say("No Proposal waits.")
    : toolCall("withdraw_proposal", { pendingApprovalId });
};

export const fakeOfferMessage = (
  ownerText: string,
  toolResult: string | undefined,
  instructionsAndContext: string
) => {
  if (ownerText === fakeWithdrawalText) {
    return fakeWithdrawal(toolResult, instructionsAndContext);
  }
  if (ownerText.startsWith(fakeProposalTapOpening)) {
    return fakeTapAnswer(ownerText, toolResult);
  }
  if (toolResult === undefined) {
    return toolCall("list_open_loops", {});
  }
  const listed = decodeListed(toolResult);
  if (Option.isNone(listed)) {
    return say("I can drop it, tap the button.");
  }
  const wanted = ownerText.slice(fakeOfferPrefix.length).split("; ");
  const matches = wanted.flatMap((words) => {
    const match = listed.value.openLoops.find((openLoop) =>
      openLoop.text.includes(words)
    );
    return match === undefined ? [] : [match];
  });
  return matches.length < wanted.length
    ? say(`Nothing open matches one of: ${wanted.join("; ")}`)
    : fakeProposalOf(matches);
};
