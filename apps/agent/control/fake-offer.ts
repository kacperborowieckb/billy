import { Option, Schema } from "effect";

import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { openProposalsRule } from "../src/personal-agent/open-proposals-rule.ts";
import { decodeSetPreset } from "./fake-identity.ts";

export const fakeOfferPrefix = "offer drop: ";
export const fakeMenuOfferPrefix = "offer menu: ";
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
  ownerText.startsWith(fakeMenuOfferPrefix) ||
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
  const preset = decodeSetPreset(toolResult);
  if (Option.isSome(preset)) {
    return `Tapped: voice ${preset.value.preset}`;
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

const closeActionOf = (
  { noteId }: ListedOpenLoop,
  reason: "done" | "dropped"
) => ({
  tool: notesToolName,
  input: { op: "close_loop", noteIds: [noteId], reason },
});

const fakeDropProposalOf = (openLoops: readonly ListedOpenLoop[]) =>
  toolCall("make_proposal", {
    choices: [
      {
        name:
          openLoops.length === 1 ? "Drop it" : `Drop all ${openLoops.length}`,
        actions: openLoops.map((openLoop) =>
          closeActionOf(openLoop, "dropped")
        ),
      },
    ],
  });

const fakeMenuProposalOf = (openLoop: ListedOpenLoop) =>
  toolCall("make_proposal", {
    choices: [
      { name: "I did it", actions: [closeActionOf(openLoop, "done")] },
      { name: "Drop it", actions: [closeActionOf(openLoop, "dropped")] },
    ],
  });

const openLoopWith = (openLoops: readonly ListedOpenLoop[], words: string) =>
  openLoops.find((openLoop) => openLoop.text.includes(words));

const nothingMatches = (words: string) =>
  say(`Nothing open matches one of: ${words}`);

type ProposalFor = (
  openLoops: readonly ListedOpenLoop[],
  words: string
) => ReturnType<typeof say> | ReturnType<typeof toolCall>;

const dropProposalFor = (
  openLoops: readonly ListedOpenLoop[],
  words: string
) => {
  const wanted = words.split("; ");
  const matches = wanted.flatMap((part) => {
    const match = openLoopWith(openLoops, part);
    return match === undefined ? [] : [match];
  });
  return matches.length < wanted.length
    ? nothingMatches(words)
    : fakeDropProposalOf(matches);
};

const menuProposalFor = (
  openLoops: readonly ListedOpenLoop[],
  words: string
) => {
  const match = openLoopWith(openLoops, words);
  return match === undefined
    ? nothingMatches(words)
    : fakeMenuProposalOf(match);
};

interface OpenLoopOffer {
  readonly words: string;
  readonly askForTap: string;
  readonly proposalFor: ProposalFor;
}

const openLoopOfferOf = (ownerText: string): OpenLoopOffer =>
  ownerText.startsWith(fakeMenuOfferPrefix)
    ? {
        words: ownerText.slice(fakeMenuOfferPrefix.length),
        askForTap: "Did you do it? Choose and tap the button.",
        proposalFor: menuProposalFor,
      }
    : {
        words: ownerText.slice(fakeOfferPrefix.length),
        askForTap: "I can drop it, tap the button.",
        proposalFor: dropProposalFor,
      };

const fakeOpenLoopOffer = (
  { words, askForTap, proposalFor }: OpenLoopOffer,
  toolResult: string | undefined
) => {
  if (toolResult === undefined) {
    return toolCall(notesToolName, { op: "open_loops" });
  }
  return Option.match(decodeListed(toolResult), {
    onNone: () => say(askForTap),
    onSome: ({ openLoops }) => proposalFor(openLoops, words),
  });
};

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

const waitsInOpenProposal = (words: string, instructionsAndContext: string) =>
  instructionsAndContext.includes(openProposalsRule) &&
  instructionsAndContext
    .split("\n")
    .some((line) => listedProposalId.test(line) && line.includes(words));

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
  const offer = openLoopOfferOf(ownerText);
  return waitsInOpenProposal(offer.words, instructionsAndContext)
    ? say(`My offer for ${offer.words} still waits for your tap.`)
    : fakeOpenLoopOffer(offer, toolResult);
};
