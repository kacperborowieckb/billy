import type {
  LiveView,
  StopLiveViewAnswer,
  StopLiveViewRequest,
  WatchLiveViewRequest,
} from "@repo/contracts/live-view";
import { RpcTarget } from "cloudflare:workers";
import { Option } from "effect";
import type { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { stopWatchedJob, watchJob } from "./watched-job.ts";

type ViewEffect =
  | ReturnType<typeof stopWatchedJob>
  | ReturnType<typeof watchJob>;

interface ViewHost {
  readonly run: <Value, Failure>(
    effect: Effect.Effect<Value, Failure, Effect.Services<ViewEffect>>
  ) => Promise<Value>;
  readonly behavior: BehaviorConfig;
  readonly mayOpen: () => boolean;
}

export class LiveViewPort extends RpcTarget {
  private readonly host: ViewHost;

  constructor(host: ViewHost) {
    super();
    this.host = host;
  }

  async watch(request: WatchLiveViewRequest): Promise<LiveView | undefined> {
    if (!this.host.mayOpen()) {
      return undefined;
    }
    const view = await this.host.run(watchJob(request));
    return this.host.mayOpen() ? Option.getOrUndefined(view) : undefined;
  }

  async stop({
    jobId,
  }: StopLiveViewRequest): Promise<StopLiveViewAnswer | undefined> {
    return this.host.mayOpen()
      ? Option.getOrUndefined(
          await this.host.run(stopWatchedJob(jobId, this.host.behavior))
        )
      : undefined;
  }
}
