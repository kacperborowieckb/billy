import { Option, Schema } from "effect";

import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";

export const fakeOfferPrefix = "offer drop: ";
export const fakeProfileOfferPrefix = "offer remember: ";
export const fakeServiceOfferPrefix = "offer page: ";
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

const KeptProfileEntrySchema = Schema.fromJsonString(
  Schema.Struct({ entryId: Schema.String, text: Schema.String })
);

const ServiceCallSchema = Schema.fromJsonString(
  Schema.Struct({
    connection: Schema.String,
    tool: Schema.String,
    status: Schema.String,
  })
);

const decodeServiceCall = Schema.decodeUnknownOption(ServiceCallSchema);
const decodeKept = Schema.decodeUnknownOption(KeptProfileEntrySchema);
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

const offerOf = (name: string, tool: string, input: Record<string, unknown>) =>
  toolCall("make_proposal", {
    choices: [{ name, actions: [{ tool, input }] }],
  });

const fakeProfileOffer = (ownerText: string, toolResult: string | undefined) =>
  toolResult === undefined
    ? offerOf("Remember it", "update_profile", {
        action: "add",
        kind: "fact",
        text: ownerText.slice(fakeProfileOfferPrefix.length),
      })
    : say("I can remember it, tap the button.");

const fakeServiceOffer = (ownerText: string, toolResult: string | undefined) =>
  toolResult === undefined
    ? offerOf("Create it", "call_mcp_tool", {
        connection: testMcpCatalogId,
        tool: "create_page",
        arguments: { title: ownerText.slice(fakeServiceOfferPrefix.length) },
      })
    : say("I can create the page, tap the button.");

export const isFakeOffer = (ownerText: string) =>
  ownerText === fakeWithdrawalText ||
  ownerText.startsWith(fakeOfferPrefix) ||
  ownerText.startsWith(fakeProfileOfferPrefix) ||
  ownerText.startsWith(fakeServiceOfferPrefix) ||
  ownerText.startsWith(fakeProposalTapOpening);

const tappedTextOf = (toolResult: string | undefined) => {
  const closed = decodeClosed(toolResult);
  if (Option.isSome(closed)) {
    return `Tapped: ${closed.value.openLoop.state} ${closed.value.text}`;
  }
  const called = decodeServiceCall(toolResult);
  if (Option.isSome(called)) {
    const { connection, tool, status } = called.value;
    return `Tapped: ${connection} ${tool} ${status}`;
  }
  return Option.match(decodeKept(toolResult), {
    onNone: () => "Tapped, but nothing changed.",
    onSome: ({ text }) => `Tapped: remembered ${text}`,
  });
};

const fakeTapAnswer = (ownerText: string, toolResult: string | undefined) => {
  const answer = tappedTextOf(toolResult);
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
  if (ownerText.startsWith(fakeProfileOfferPrefix)) {
    return fakeProfileOffer(ownerText, toolResult);
  }
  if (ownerText.startsWith(fakeServiceOfferPrefix)) {
    return fakeServiceOffer(ownerText, toolResult);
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
