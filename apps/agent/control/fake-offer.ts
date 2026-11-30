import { Option, Schema } from "effect";

export const fakeOfferPrefix = "offer drop: ";
export const fakeProposalTapOpening =
  "The Owner tapped a button of your Proposal";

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
  ownerText.startsWith(fakeOfferPrefix) ||
  ownerText.startsWith(fakeProposalTapOpening);

const fakeTapAnswer = (toolResult: string | undefined) => {
  const closed = decodeClosed(toolResult);
  return say(
    Option.isSome(closed)
      ? `Tapped: ${closed.value.openLoop.state} ${closed.value.text}`
      : "Tapped, but it was not closed."
  );
};

export const fakeOfferMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  if (ownerText.startsWith(fakeProposalTapOpening)) {
    return fakeTapAnswer(toolResult);
  }
  if (toolResult === undefined) {
    return toolCall("list_open_loops", {});
  }
  const listed = decodeListed(toolResult);
  if (Option.isNone(listed)) {
    return say("I can drop it, tap the button.");
  }
  const words = ownerText.slice(fakeOfferPrefix.length);
  const match = listed.value.openLoops.find((openLoop) =>
    openLoop.text.includes(words)
  );
  return match === undefined
    ? say(`Nothing open matches: ${words}`)
    : toolCall("make_proposal", {
        choices: [
          {
            name: "Drop it",
            actions: [
              {
                tool: "close_open_loop",
                input: { noteId: match.noteId, reason: "dropped" },
              },
            ],
          },
        ],
      });
};
