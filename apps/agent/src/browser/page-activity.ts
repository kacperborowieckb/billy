import { Schema } from "effect";

import type { CdpEvent } from "./cdp-connection.ts";

const minimumWaitMillis = 300;
const quietMillis = 1000;
const longestSettleMillis = 8000;
const loadTimeoutMillis = 30_000;
const pollMillis = 100;

const isRequestEvent = Schema.is(Schema.Struct({ requestId: Schema.String }));

const isDocumentRequest = Schema.is(
  Schema.Struct({
    type: Schema.Literal("Document"),
    frameId: Schema.String,
    requestId: Schema.String,
  })
);

const isDocumentResponse = Schema.is(
  Schema.Struct({
    type: Schema.Literal("Document"),
    frameId: Schema.String,
    response: Schema.Struct({ status: Schema.Number }),
  })
);

const isRestoredPage = Schema.is(
  Schema.Struct({
    type: Schema.Literal("BackForwardCacheRestore"),
    frame: Schema.Struct({ id: Schema.String }),
  })
);

const isWindowOpen = Schema.is(Schema.Struct({ url: Schema.String }));

export class PageActivity {
  readonly #mainFrameId: string;
  readonly #requests = new Set<string>();
  #documentRequest: string | undefined;
  #lastChange = 0;
  #readySince: number | undefined = 0;
  #status: number | undefined;
  #openedWindowUrl: string | undefined;

  constructor(mainFrameId: string) {
    this.#mainFrameId = mainFrameId;
  }

  get status() {
    return this.#status;
  }

  takeOpenedWindowUrl() {
    const url = this.#openedWindowUrl;
    this.#openedWindowUrl = undefined;
    return url;
  }

  observe({ method, params }: CdpEvent) {
    switch (method) {
      case "Network.requestWillBeSent": {
        this.#started(params);
        break;
      }
      case "Network.responseReceived": {
        if (
          isDocumentResponse(params) &&
          params.frameId === this.#mainFrameId
        ) {
          this.#status = params.response.status;
        }
        break;
      }
      case "Network.loadingFinished": {
        this.#ended(params);
        break;
      }
      case "Network.loadingFailed": {
        this.#ended(params);
        if (
          isRequestEvent(params) &&
          params.requestId === this.#documentRequest
        ) {
          this.#ready();
        }
        break;
      }
      case "Page.domContentEventFired": {
        this.#ready();
        break;
      }
      case "Page.frameNavigated": {
        if (isRestoredPage(params) && params.frame.id === this.#mainFrameId) {
          this.#status = undefined;
        }
        break;
      }
      case "Page.windowOpen": {
        if (isWindowOpen(params)) {
          this.#openedWindowUrl = params.url;
        }
        break;
      }
      default: {
        break;
      }
    }
  }

  async settled() {
    const startedAt = Date.now();
    await scheduler.wait(minimumWaitMillis);
    while (!this.#isSettled(startedAt)) {
      // oxlint-disable-next-line no-await-in-loop
      await scheduler.wait(pollMillis);
    }
  }

  #isSettled(startedAt: number) {
    const now = Date.now();
    if (now - startedAt >= loadTimeoutMillis) {
      return true;
    }
    if (this.#readySince === undefined) {
      return false;
    }
    const isQuiet =
      this.#requests.size === 0 && now - this.#lastChange >= quietMillis;
    return (
      isQuiet ||
      now - Math.max(this.#readySince, startedAt) >= longestSettleMillis
    );
  }

  #started(params: unknown) {
    if (!isRequestEvent(params)) {
      return;
    }
    this.#lastChange = Date.now();
    this.#requests.add(params.requestId);
    if (isDocumentRequest(params) && params.frameId === this.#mainFrameId) {
      this.#requests.clear();
      this.#requests.add(params.requestId);
      this.#documentRequest = params.requestId;
      this.#readySince = undefined;
      this.#status = undefined;
    }
  }

  #ended(params: unknown) {
    if (isRequestEvent(params)) {
      this.#lastChange = Date.now();
      this.#requests.delete(params.requestId);
    }
  }

  #ready() {
    this.#readySince = Date.now();
    this.#lastChange = Date.now();
  }
}
