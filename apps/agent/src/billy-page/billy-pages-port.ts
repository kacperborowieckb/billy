import type {
  CurrentPageSource,
  CurrentPageSourceRequest,
  LastPageValues,
  PageList,
} from "@repo/contracts/billy-page";
import { RpcTarget } from "cloudflare:workers";
import { Option } from "effect";
import type { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { currentPageSource, lastPageValues } from "./open-page.ts";
import { pageList } from "./page-list.ts";

type OpenEffect =
  | ReturnType<typeof currentPageSource>
  | ReturnType<typeof lastPageValues>
  | ReturnType<typeof pageList>;

interface PagesHost {
  readonly run: <Value, Failure>(
    effect: Effect.Effect<Value, Failure, Effect.Services<OpenEffect>>
  ) => Promise<Value>;
  readonly behavior: BehaviorConfig;
  readonly mayOpen: () => boolean;
}

export class BillyPagesPort extends RpcTarget {
  private readonly host: PagesHost;

  constructor(host: PagesHost) {
    super();
    this.host = host;
  }

  async list(): Promise<PageList | undefined> {
    return this.host.mayOpen() ? await this.host.run(pageList()) : undefined;
  }

  async lastValues(pageId: string): Promise<LastPageValues | undefined> {
    return this.host.mayOpen()
      ? Option.getOrUndefined(
          await this.host.run(lastPageValues(pageId, this.host.behavior))
        )
      : undefined;
  }

  async currentSource(
    request: CurrentPageSourceRequest
  ): Promise<CurrentPageSource | undefined> {
    return this.host.mayOpen()
      ? Option.getOrUndefined(
          await this.host.run(currentPageSource(request, this.host.behavior))
        )
      : undefined;
  }
}
