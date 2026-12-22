import { Schema } from "effect";

import { BrowserFailed } from "./browser-failed.ts";
import type { CdpConnection, CdpEvent } from "./cdp-connection.ts";
import { isOnExcludedSite } from "./excluded-sites.ts";
import type { ExcludedSites } from "./excluded-sites.ts";

const isPausedRequest = Schema.is(
  Schema.Struct({
    requestId: Schema.String,
    request: Schema.Struct({ url: Schema.String }),
    frameId: Schema.String,
    resourceType: Schema.String,
  })
);

const urlPatternsOf = (site: string) =>
  ["//", ".", "@"].map((before) => ({ urlPattern: `*${before}${site}*` }));

export class ExcludedSiteGuard {
  readonly #connection: CdpConnection;
  readonly #sites: ExcludedSites;
  readonly #mainFrameId: string;
  #refusedUrl: string | undefined;

  private constructor(
    connection: CdpConnection,
    sites: ExcludedSites,
    mainFrameId: string
  ) {
    this.#connection = connection;
    this.#sites = sites;
    this.#mainFrameId = mainFrameId;
  }

  static async start(
    connection: CdpConnection,
    sites: ExcludedSites,
    mainFrameId: string
  ) {
    const guard = new ExcludedSiteGuard(connection, sites, mainFrameId);
    if (sites.length > 0) {
      connection.listen((event) => guard.#observe(event));
      await connection.send({
        method: "Fetch.enable",
        params: {
          patterns: sites.flatMap(urlPatternsOf),
        },
      });
    }
    return guard;
  }

  async whileOnPermittedSites<Value>(work: () => Promise<Value>) {
    try {
      const value = await work();
      this.#failWhenRefused();
      return value;
    } catch (error) {
      this.#failWhenRefused();
      throw error;
    }
  }

  #failWhenRefused() {
    if (this.#refusedUrl !== undefined) {
      throw new BrowserFailed({
        reason: "excluded_site",
        detail: "this Instance does not automate the site",
        url: this.#refusedUrl,
      });
    }
  }

  async #observe({ method, sessionId, params }: CdpEvent) {
    if (
      method !== "Fetch.requestPaused" ||
      sessionId !== undefined ||
      !isPausedRequest(params)
    ) {
      return;
    }
    const { requestId, request, frameId, resourceType } = params;
    const isExcluded = isOnExcludedSite(request.url, this.#sites);
    if (
      isExcluded &&
      resourceType === "Document" &&
      frameId === this.#mainFrameId
    ) {
      this.#refusedUrl ??= request.url;
    }
    try {
      await this.#connection.send(
        isExcluded
          ? {
              method: "Fetch.failRequest",
              params: { requestId, errorReason: "BlockedByClient" },
            }
          : { method: "Fetch.continueRequest", params: { requestId } }
      );
    } catch (error) {
      console.warn("A paused request of a page was not answered", error);
    }
  }
}
