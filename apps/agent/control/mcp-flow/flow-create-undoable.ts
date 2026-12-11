import { Console, Effect } from "effect";

import { expectText, flowCheck } from "./flow-checks.ts";
import { callsOf } from "./flow-run.ts";
import type { FlowRun } from "./flow-run.ts";

export const createRunsWithUndo = Effect.fnUntraced(
  function* createRunsWithUndo(run: FlowRun, createdTitle: string) {
    const { owner } = run;
    const done = `Created page ${createdTitle}.`;
    yield* owner.say(`notion create ${createdTitle}`);
    const reply = yield* owner.nextMessage(done);
    yield* expectText(done, reply, done);
    yield* expectText(done, reply, "Done: change in Notion");
    yield* flowCheck(
      done,
      JSON.stringify(reply.buttons ?? []).includes("Undo"),
      "the reply has no Undo button"
    );
    const calls = yield* callsOf(run, "notion-create-pages");
    yield* flowCheck(
      done,
      calls.length === 1,
      `the server got ${JSON.stringify(calls)}`
    );
    yield* Console.log(
      "The fake Notion server ran notion-create-pages with no tap: it is Undoable."
    );
  }
);
