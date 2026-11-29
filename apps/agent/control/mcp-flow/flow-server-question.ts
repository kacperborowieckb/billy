import { Console, Effect } from "effect";

import { fakeNotionSharedQuery } from "./fake-notion.ts";
import { expectText, flowCheck } from "./flow-checks.ts";
import type { FlowRun } from "./flow-run.ts";

export const serverQuestionAsksTheOwner = Effect.fnUntraced(
  function* serverQuestionAsksTheOwner({ owner, observe }: FlowRun) {
    yield* Console.log(
      "\n== 10c. Notion asks the Owner a question in the middle of a call"
    );
    yield* owner.say(`notion ask ${fakeNotionSharedQuery}`);
    yield* expectText(
      "question reply",
      yield* owner.nextMessage("question reply"),
      "Notion asks you to confirm."
    );
    const question = yield* owner.nextMessage("Server Question");
    yield* expectText(
      "Server Question",
      question,
      'Notion asks: "Share the search results with Acme Workspace?"'
    );
    yield* flowCheck(
      "Server Question buttons",
      question.buttons?.map(({ text }) => text).join(",") ===
        "Allow once,Deny,Decline",
      `the buttons are ${JSON.stringify(question.buttons)}`
    );
    yield* owner.press(question, "Allow once");
    yield* expectText(
      "answer of the Server Question",
      yield* owner.nextEdit("answer of the Server Question"),
      "Answered choice 1 of 2, done"
    );
    yield* expectText(
      "answer reply",
      yield* owner.nextMessage("answer reply"),
      "Notion ran the search."
    );
    const { serverCalls } = yield* observe;
    const searches = serverCalls.filter(
      ({ tool, arguments: args }) =>
        tool === "notion-search" &&
        JSON.stringify(args) ===
          JSON.stringify({ query: fakeNotionSharedQuery })
    );
    yield* flowCheck(
      "Server Question retry",
      searches.length === 2,
      `the server got ${JSON.stringify(serverCalls)}`
    );
    yield* Console.log(
      "Notion asked once, the Owner chose Allow once, and code sent the same call again with the answer and the exact state."
    );
  }
);
