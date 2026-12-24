import type {
  AskAboutPageAnswer,
  CurrentPageSource,
  CurrentPageSourceRequest,
  LastPageValues,
  PageList,
  UpdatePageAnswer,
  SharePageAnswer,
  SharePageRequest,
} from "@repo/contracts/billy-page";
import { RpcTarget } from "cloudflare:workers";
import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import { thenRearm } from "../schedule/schedules.ts";
import { currentPageSource, lastPageValues } from "./open-page.ts";
import { askAboutPage } from "./page-asked-about.ts";
import { pageList } from "./page-list.ts";
import { sharePage } from "./share-page.ts";
import { updatePage } from "./update-page.ts";

const updateThenRearm = (pageId: string, behavior: BehaviorConfig) =>
  updatePage(pageId, behavior).pipe(
    Effect.map(Option.map((update): UpdatePageAnswer => ({ update }))),
    thenRearm
  );

type OpenEffect =
  | ReturnType<typeof askAboutPage>
  | ReturnType<typeof currentPageSource>
  | ReturnType<typeof lastPageValues>
  | ReturnType<typeof pageList>
  | ReturnType<typeof sharePage>
  | ReturnType<typeof updateThenRearm>;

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

  async update(pageId: string): Promise<UpdatePageAnswer | undefined> {
    return this.host.mayOpen()
      ? Option.getOrUndefined(
          await this.host.run(updateThenRearm(pageId, this.host.behavior))
        )
      : undefined;
  }

  async ask(pageId: string): Promise<AskAboutPageAnswer | undefined> {
    return this.host.mayOpen()
      ? Option.getOrUndefined(await this.host.run(askAboutPage(pageId)))
      : undefined;
  }

  async share(
    request: SharePageRequest,
    shownIn: ChannelName
  ): Promise<SharePageAnswer | undefined> {
    return this.host.mayOpen()
      ? Option.getOrUndefined(
          await this.host.run(sharePage(request, shownIn, this.host.behavior))
        )
      : undefined;
  }
}
