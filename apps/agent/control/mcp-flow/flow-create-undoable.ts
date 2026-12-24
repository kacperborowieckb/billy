import { Console, Effect } from "effect";

import {
  expectNoButtonsAndNoLines,
  expectText,
  flowCheck,
} from "./flow-checks.ts";
import { callsOf } from "./flow-run.ts";
import type { FlowRun } from "./flow-run.ts";

export const createRunsWithNoTap = Effect.fnUntraced(
  function* createRunsWithNoTap(run: FlowRun, createdTitle: string) {
    const { owner } = run;
    const done = `Created page ${createdTitle}.`;
    yield* owner.say(`notion create ${createdTitle}`);
    const reply = yield* owner.nextMessage(done);
    yield* expectText(done, reply, done);
    yield* expectNoButtonsAndNoLines(done, reply);
    const calls = yield* callsOf(run, "notion-create-pages");
    yield* flowCheck(
      done,
      calls.length === 1,
      `the server got ${JSON.stringify(calls)}`
    );
    yield* Console.log(
      "The fake Notion server ran notion-create-pages with no tap: it is Undoable. The reply names the page, so code adds nothing."
    );
  }
);
