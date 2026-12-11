import { Console, Effect } from "effect";

import { expectText, flowCheck } from "./flow-checks.ts";
import { callsOf } from "./flow-run.ts";
import type { FlowRun } from "./flow-run.ts";

export const changedToolsKeepTheirGate = Effect.fnUntraced(
  function* changedToolsKeepTheirGate(run: FlowRun) {
    const { owner, changeTool } = run;
    yield* Console.log("\n== 11. The server changes two tools");
    const searches = yield* callsOf(run, "notion-search");
    yield* changeTool("notion-search");
    yield* owner.say("notion read reading list");
    yield* expectText(
      "read of a changed tool",
      yield* owner.nextMessage("read of a changed tool"),
      "Read page Reading list"
    );
    const searchesAfter = yield* callsOf(run, "notion-search");
    yield* flowCheck(
      "read of a changed tool",
      searchesAfter.length === searches.length + 1,
      `the server got ${JSON.stringify(searchesAfter)}`
    );
    yield* owner.say("notion comment Late");
    yield* owner.nextMessage("comment reply");
    const approval = yield* owner.nextMessage("comment Approval request");
    yield* changeTool("notion-create-comment");
    yield* owner.press(approval, "Approve");
    yield* expectText(
      "Approve of a changed tool",
      yield* owner.nextEdit("Approve of a changed tool"),
      "Approved, but it failed"
    );
    yield* owner.nextMessage("answer after the changed tool");
    const comments = yield* callsOf(run, "notion-create-comment");
    yield* flowCheck(
      "Approve of a changed tool",
      comments.length === 0,
      `the server got ${JSON.stringify(comments)}`
    );
    yield* Console.log(
      "The fake Notion server got one search and no comment of a changed tool."
    );
  }
);
