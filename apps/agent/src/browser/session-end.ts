import { BrowserFailed } from "./browser-failed.ts";

export class SessionEnd {
  readonly #ended = Promise.withResolvers<undefined>();

  #hasEnded = false;

  readonly promise = this.#ended.promise;

  end() {
    this.#hasEnded = true;
    this.#ended.resolve(undefined);
  }

  throwIfEnded() {
    if (this.#hasEnded) {
      throw new BrowserFailed({
        reason: "connection_dropped",
        detail: "the session on the Owner Computer ended",
      });
    }
  }
}
