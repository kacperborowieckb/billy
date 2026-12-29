import { Console, Effect, Option, Result } from "effect";
import { Command, Flag } from "effect/cli";

import { startLocalServer } from "../local-server.ts";
import {
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
} from "../operator.ts";
import { ownerWithOpenRuns } from "./lab-owner.ts";
import type { LabInstance } from "./lab-route.ts";
import { labListener } from "./lab-server.ts";
import { mapRoutes } from "./map-routes.ts";
import { closedRunsRoutes, runsRoutes } from "./runs-routes.ts";

const defaultPort = 8790;

const noInstance: LabInstance = { workerUrl: "", token: "", ownerId: "" };

const instanceWithOwner = Effect.fnUntraced(function* instanceWithOwner(
  workerUrl: string,
  ownerId: string | undefined
) {
  const instance = { workerUrl, token: yield* operatorTokenFor(workerUrl) };
  return {
    ...instance,
    ownerId: ownerId ?? (yield* ownerWithOpenRuns(instance)),
  } satisfies LabInstance;
});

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
      const opened = yield* Effect.result(
        instanceWithOwner(url, Option.getOrUndefined(owner))
      );
      const openPort = yield* startLocalServer(
        Result.isSuccess(opened)
          ? labListener(opened.success, { ...runsRoutes, ...mapRoutes })
          : labListener(noInstance, {
              ...closedRunsRoutes(opened.failure.message),
              ...mapRoutes,
            }),
        { port }
      );
      yield* Console.log(
        `${
          Result.isSuccess(opened)
            ? `Billy Lab for Owner ${opened.success.ownerId} of ${url}`
            : `Billy Lab with only the Map, because no run can be opened: ${opened.failure.message}\nBilly Lab`
        }: http://localhost:${openPort}\nStop it with Ctrl+C.`
      );
      yield* Effect.never;
    }).pipe(Effect.scoped)
).pipe(
  Command.withDescription(
    `Open Billy Lab: a page on this machine that shows the runs of one Owner with their content, as the model saw them, and the Map: the system text and the tools of each kind of model call, from the code of this checkout. The Map needs no Worker, no network, and no Owner. The Lab only reads, it works for a local Instance and for a deployed one, and the page never gets a token. It refuses an Owner who joined with an Invite. ${operatorTokenSource}`
  )
);
