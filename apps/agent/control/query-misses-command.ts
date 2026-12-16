import { Console, Effect } from "effect";
import { Command, Flag } from "effect/cli";

import {
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
} from "./operator.ts";
import { readQueryMisses, renderQueryMisses } from "./query-misses.ts";

export const queryMisses = Command.make(
  "query-misses",
  {
    owner: Flag.String("owner").pipe(Flag.withDescription("The Owner Id")),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
  },
  ({ owner: ownerId, url }) =>
    Effect.gen(function* queryMissesCommand() {
      const token = yield* operatorTokenFor(url);
      const answer = yield* readQueryMisses({ workerUrl: url, token, ownerId });
      yield* Console.log(renderQueryMisses(answer));
    })
).pipe(
  Command.withDescription(
    `Show the query misses of one Owner through the Worker's Operator route. It shows the count for each miss kind and for each Tracker id. Each count has the first and the last time recorded. It shows no text of the Owner. ${operatorTokenSource}`
  )
);
