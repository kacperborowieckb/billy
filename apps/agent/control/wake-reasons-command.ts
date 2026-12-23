import { Console, Effect } from "effect";
import { Command, Flag } from "effect/cli";

import {
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
} from "./operator.ts";
import { readWakeReasons, renderWakeReasons } from "./wake-reasons.ts";

export const wakeReasons = Command.make(
  "wake-reasons",
  {
    owner: Flag.String("owner").pipe(Flag.withDescription("The Owner Id")),
    day: Flag.String("day").pipe(
      Flag.withDescription("The local day of the Owner, YYYY-MM-DD")
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
  },
  ({ owner: ownerId, day, url }) =>
    Effect.gen(function* wakeReasonsCommand() {
      const token = yield* operatorTokenFor(url);
      const answer = yield* readWakeReasons({
        workerUrl: url,
        token,
        ownerId,
        day,
      });
      yield* Console.log(renderWakeReasons(answer));
    })
).pipe(
  Command.withDescription(
    `Show why each wake of one Owner worked or stayed silent on one day, through the Worker's Operator route. Each line has the time, the goal plan, Schedule, Trigger, or chat message, and one reason from a closed list. It shows no text of the Owner. ${operatorTokenSource}`
  )
);
