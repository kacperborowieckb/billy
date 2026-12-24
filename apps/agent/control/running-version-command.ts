import { Console, Effect } from "effect";
import { Command, Flag } from "effect/cli";

import {
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
} from "./operator.ts";
import { readRunningVersion, renderRunningVersion } from "./running-version.ts";

export const runningVersion = Command.make(
  "running-version",
  {
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
  },
  ({ url }) =>
    Effect.gen(function* runningVersionCommand() {
      const token = yield* operatorTokenFor(url);
      const answer = yield* readRunningVersion({ workerUrl: url, token });
      yield* Console.log(renderRunningVersion(answer));
    })
).pipe(
  Command.withDescription(
    `Show the Git commit that the running Worker was deployed from, through the Worker's Operator route. It says that the commit is unknown when the deploy did not set DEPLOYED_COMMIT. ${operatorTokenSource}`
  )
);
