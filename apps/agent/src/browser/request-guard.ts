import { Schema } from "effect";

import { BrowserFailed } from "./browser-failed.ts";
import type { CdpConnection, CdpEvent } from "./cdp-connection.ts";
import { isOnExcludedSite } from "./excluded-sites.ts";
import type { ExcludedSites } from "./excluded-sites.ts";

const isPausedRequest = Schema.is(
  Schema.Struct({
    requestId: Schema.String,
    request: Schema.Struct({ url: Schema.String, method: Schema.String }),
    frameId: Schema.String,
    resourceType: Schema.String,
  })
);

const urlPatternsOf = (site: string) =>
  ["//", ".", "@"].map((before) => ({ urlPattern: `*${before}${site}*` }));

const patternOfNoRequest = { urlPattern: "*//nothing.invalid/*" };

const patternOfEachRequest = { urlPattern: "*" };

const readingMethods: ReadonlySet<string> = new Set(["GET", "HEAD"]);

export class RequestGuard {
  readonly #connection: CdpConnection;
  readonly #sites: ExcludedSites;
  readonly #mainFrameId: string;
  #refusedUrl: string | undefined;
  #stopsSending = false;
  #stoppedSends = 0;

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
    const guard = new RequestGuard(connection, sites, mainFrameId);
    connection.listen((event) => guard.#observe(event));
    await guard.#pause([patternOfNoRequest, ...sites.flatMap(urlPatternsOf)]);
    return guard;
  }

  get stoppedSends() {
    return this.#stopsSending ? this.#stoppedSends : undefined;
  }

  async stopSending() {
    this.#stopsSending = true;
    await this.#pause([patternOfEachRequest]);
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

  #pause(patterns: readonly { readonly urlPattern: string }[]) {
    return this.#connection.send({
      method: "Fetch.enable",
      params: { patterns },
    });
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

  #answerTo({
    requestId,
    request,
  }: {
    readonly requestId: string;
    readonly request: { readonly url: string; readonly method: string };
  }) {
    if (isOnExcludedSite(request.url, this.#sites)) {
      return {
        method: "Fetch.failRequest",
        params: { requestId, errorReason: "BlockedByClient" },
      };
    }
    if (this.#stopsSending && !readingMethods.has(request.method)) {
      this.#stoppedSends += 1;
      return {
        method: "Fetch.failRequest",
        params: { requestId, errorReason: "Aborted" },
      };
    }
    return { method: "Fetch.continueRequest", params: { requestId } };
  }

  async #observe({ method, sessionId, params }: CdpEvent) {
    if (
      method !== "Fetch.requestPaused" ||
      sessionId !== undefined ||
      !isPausedRequest(params)
    ) {
      return;
    }
    const { request, frameId, resourceType } = params;
    if (
      isOnExcludedSite(request.url, this.#sites) &&
      resourceType === "Document" &&
      frameId === this.#mainFrameId
    ) {
      this.#refusedUrl ??= request.url;
    }
    try {
      await this.#connection.send(this.#answerTo(params));
    } catch (error) {
      console.warn("A paused request of a page was not answered", error);
    }
  }
}
