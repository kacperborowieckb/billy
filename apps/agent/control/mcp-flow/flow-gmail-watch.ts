import { isDeepStrictEqual } from "node:util";

import { Console, Effect } from "effect";

import { fakeGmailAna } from "./fake-gmail-inbox.ts";
import {
  fakeGmailWatchLabel,
  fakeGmailWatchOf,
  fakeGmailWatchRequest,
} from "./fake-gmail-watch.ts";
import { expectText, flowCheck } from "./flow-checks.ts";
import type { FlowRun } from "./flow-run.ts";

const searchesIn = Effect.fnUntraced(function* searchesIn({
  observe,
}: FlowRun) {
  const { serverCalls } = yield* observe;
  return serverCalls.filter(({ tool }) => tool === "search_threads");
});

export const gmailWatchFlow = Effect.fnUntraced(function* gmailWatchFlow(
  run: FlowRun
) {
  const { owner } = run;
  yield* Console.log("\n== 27. Watch the mail of one person with one tap");
  const before = yield* searchesIn(run);
  yield* owner.say(fakeGmailWatchRequest);
  yield* owner.nextMessage("reply to the watch request");
  const card = yield* owner.nextMessage("watch card");
  yield* expectText(
    "watch card",
    card,
    `Watch "${fakeGmailWatchLabel}": tell you when Ana answers?`
  );
  yield* owner.press(card, "Details");
  yield* expectText(
    "watch details",
    { text: (yield* owner.nextDocument("watch details")).content },
    "It checks about every 30 minutes."
  );
  yield* owner.press(card, "Start");
  yield* expectText(
    "started watch",
    yield* owner.nextMessage("started watch"),
    `I watch "${fakeGmailWatchLabel}" now`
  );
  const reads = (yield* searchesIn(run)).slice(before.length);
  const { read: frozen } = fakeGmailWatchOf(fakeGmailAna);
  yield* flowCheck(
    "reads of the watch",
    reads.length > 0 &&
      reads.every((read) =>
        isDeepStrictEqual(read.arguments, frozen.arguments)
      ),
    `the server got ${JSON.stringify(reads)}`
  );
  yield* Console.log(
    `The fake Gmail server got: ${JSON.stringify(frozen.arguments)}`
  );
});
