import { Console, Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";

import { startLocalServer } from "../local-server.ts";
import {
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
} from "../operator.ts";
import { ownerWithOpenRuns } from "./lab-owner.ts";
import { labListener } from "./lab-server.ts";
import { runsRoutes } from "./runs-routes.ts";

const defaultPort = 8790;

const labRoutes = { ...runsRoutes };

export const lab = Command.make(
  "lab",
  {
    owner: Flag.String("owner").pipe(
      Flag.withDescription(
        "The Owner Id. Without it, the Lab opens the one Owner who did not join with an Invite."
      ),
      Flag.optional
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
    port: Flag.Int("port").pipe(
      Flag.withDescription("The port of the Lab on this machine"),
      Flag.withDefault(defaultPort)
    ),
  },
  ({ owner, url, port }) =>
    Effect.gen(function* labCommand() {
      const instance = { workerUrl: url, token: yield* operatorTokenFor(url) };
      const ownerId = Option.isSome(owner)
        ? owner.value
        : yield* ownerWithOpenRuns(instance);
      const openPort = yield* startLocalServer(
        labListener({ ...instance, ownerId }, labRoutes),
        { port }
      );
      yield* Console.log(
        `Billy Lab for Owner ${ownerId} of ${url}: http://localhost:${openPort}\nStop it with Ctrl+C.`
      );
      yield* Effect.never;
    }).pipe(Effect.scoped)
).pipe(
  Command.withDescription(
    `Open Billy Lab: a page on this machine that shows the runs of one Owner with their content, as the model saw them. It only reads, it works for a local Instance and for a deployed one, and the page never gets a token. It refuses an Owner who joined with an Invite. ${operatorTokenSource}`
  )
);
