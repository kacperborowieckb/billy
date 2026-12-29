import {
  watchLiveViewPath,
  WatchLiveViewRequestSchema,
} from "@repo/contracts/live-view";
import type { WatchLiveViewAnswer } from "@repo/contracts/live-view";
import { Schema } from "effect";

import { bearerToken, matchesSecret } from "../../src/edge/secret.ts";
import {
  LiveTrialRequestSchema,
  liveTrialRoute,
  motionPagePath,
} from "./live-trial-contract.ts";
import type { LiveViewTrial } from "./live-view-trial.ts";
import { motionPageResponse } from "./motion-page.ts";

interface LiveTrialRouteEnv {
  readonly LIVE_VIEW_TRIAL: DurableObjectNamespace<LiveViewTrial>;
  readonly TRIAL_KEY: string;
}

const routes: Readonly<
  Record<
    string,
    (trial: DurableObjectStub<LiveViewTrial>, body: unknown) => Promise<unknown>
  >
> = {
  [`POST ${liveTrialRoute}`]: (trial, body) =>
    trial.run(Schema.decodeUnknownSync(LiveTrialRequestSchema)(body)),
  [`POST ${watchLiveViewPath}`]: async (trial, body) =>
    ({
      view: await trial.watch(
        Schema.decodeUnknownSync(WatchLiveViewRequestSchema)(body)
      ),
    }) satisfies WatchLiveViewAnswer,
};

export const liveTrialAnswerOf = async (
  request: Request,
  { LIVE_VIEW_TRIAL, TRIAL_KEY }: LiveTrialRouteEnv
) => {
  const route = `${request.method} ${new URL(request.url).pathname}`;
  if (route === `GET ${motionPagePath}`) {
    return motionPageResponse();
  }
  const answerOf = routes[route];
  if (answerOf === undefined) {
    return;
  }
  return matchesSecret(bearerToken(request), TRIAL_KEY)
    ? Response.json(
        await answerOf(
          LIVE_VIEW_TRIAL.getByName("live-trial"),
          await request.json()
        )
      )
    : new Response("Unauthorized", { status: 401 });
};
