import { Console, Effect } from "effect";

import { expectText } from "./flow-checks.ts";
import type { FlowRun } from "./flow-run.ts";

export const disconnectFlow = Effect.fnUntraced(function* disconnectFlow({
  owner,
}: FlowRun) {
  yield* Console.log("\n== 12. Disconnect");
  yield* owner.say("notion disconnect");
  yield* owner.nextMessage("disconnect reply");
  const approval = yield* owner.nextMessage("disconnect Approval request");
  yield* expectText(
    "disconnect Approval request",
    approval,
    "Disconnect Notion"
  );
  yield* owner.press(approval, "Approve");
  yield* expectText(
    "Approve of the disconnect",
    yield* owner.nextEdit("Approve of the disconnect"),
    "Approved, done"
  );
  yield* owner.nextMessage("answer after the disconnect");
});
