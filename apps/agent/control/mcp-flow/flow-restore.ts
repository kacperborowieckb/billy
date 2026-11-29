import { isDeepStrictEqual } from "node:util";

import { Console, Effect } from "effect";

import { fakeNotionRestoreTime } from "./fake-notion-model.ts";
import { fakeNotionPageIds } from "./fake-notion.ts";
import { expectText, flowCheck } from "./flow-checks.ts";
import type { FlowRun } from "./flow-run.ts";

export const restoreShowsItsChanges = Effect.fnUntraced(
  function* restoreShowsItsChanges({ owner, observe }: FlowRun) {
    yield* Console.log("\n== 10b. A restore shows what it undoes");
    yield* owner.say(`notion restore ${fakeNotionPageIds.tripPlan}`);
    yield* owner.nextMessage("restore reply");
    const approval = yield* owner.nextMessage("restore Approval request");
    yield* expectText(
      "restore Approval request",
      approval,
      `Notion: restore "${fakeNotionPageIds.tripPlan}" to its version of "${fakeNotionRestoreTime}". It undoes (changes from Notion): changed "Lisbon in May" to "Lisbon in June" by "Ana Nowak"; added "Book the hotel" by "Jan Kowalski".`
    );
    yield* owner.press(approval, "Reject");
    yield* expectText(
      "Reject of the restore",
      yield* owner.nextEdit("Reject of the restore"),
      "Rejected"
    );
    const { serverCalls } = yield* observe;
    const reads = serverCalls.filter(
      ({ tool }) => tool === "notion-get-version-changes"
    );
    const restores = serverCalls.filter(
      ({ tool }) => tool === "notion-restore-version"
    );
    yield* flowCheck(
      "restore",
      restores.length === 0 &&
        reads.length === 1 &&
        isDeepStrictEqual(reads[0]?.arguments, {
          page: fakeNotionPageIds.tripPlan,
          start_time: fakeNotionRestoreTime,
        }),
      `the server got ${JSON.stringify(serverCalls)}`
    );
    yield* Console.log(
      "Code read the changes since the restore time, and the fake Notion server restored nothing."
    );
  }
);
