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
import { defaultMomentsFolder } from "./try/kept-moments.ts";
import { tryModelAccessOf } from "./try/try-model-access.ts";
import { tryRoutes } from "./try/try-routes.ts";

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
    realModel: Flag.Boolean("real-model").pipe(
      Flag.withDescription(
        "Let the view Try call the real model through AI Gateway. Needs AI_GATEWAY_URL and AI_GATEWAY_TOKEN. This costs money, and each try starts only after a press on the page. Without it, Try uses the fake model with no network and no cost."
      ),
      Flag.withDefault(false)
    ),
  },
  ({ owner, url, port, realModel }) =>
    Effect.gen(function* labCommand() {
      const codeRoutes = {
        ...mapRoutes,
        ...tryRoutes({
          access: yield* tryModelAccessOf(realModel),
          momentsFolder: defaultMomentsFolder(),
        }),
      };
      const opened = yield* Effect.result(
        instanceWithOwner(url, Option.getOrUndefined(owner))
      );
      const openPort = yield* startLocalServer(
        Result.isSuccess(opened)
          ? labListener(opened.success, { ...runsRoutes, ...codeRoutes })
          : labListener(noInstance, {
              ...closedRunsRoutes(opened.failure.message),
              ...codeRoutes,
            }),
        { port }
      );
      yield* Console.log(
        `${
          Result.isSuccess(opened)
            ? `Billy Lab for Owner ${opened.success.ownerId} of ${url}`
            : `Billy Lab with no runs, because no run can be opened: ${opened.failure.message}\nBilly Lab`
        }: http://localhost:${openPort}\nStop it with Ctrl+C.`
      );
      yield* Effect.never;
    }).pipe(Effect.scoped)
).pipe(
  Command.withDescription(
    `Open Billy Lab: a page on this machine that shows the runs of one Owner with their content, as the model saw them, and the Map: the system text and the tools of each kind of model call, from the code of this checkout. The Map needs no Worker, no network, and no Owner. The view Try sends a request again with other words, tools, or another model. It runs no tool. The Lab never changes an Instance, it works for a local Instance and for a deployed one, and the page never gets a token. It refuses an Owner who joined with an Invite. ${operatorTokenSource}`
  )
);
