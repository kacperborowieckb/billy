import { Schema } from "effect";

import { connectToChrome } from "./chrome-connection.ts";
import {
  chromeRouteOf,
  chromesRoute,
  StartedChromeSchema,
  versionRouteOf,
} from "./local-chrome-contract.ts";

const versionPath = "/json/version";

const startChrome = async (
  chromesUrl: string,
  env: ContainerStartupOptions["env"]
) => {
  const response = await fetch(new URL(chromesRoute, chromesUrl), {
    method: "POST",
    body: JSON.stringify({
      timeZone: env?.["TZ"],
      locale: env?.["BROWSER_LOCALE"],
    }),
  });
  const { id } = Schema.decodeUnknownSync(StartedChromeSchema)(
    await response.json()
  );
  return id;
};

export class LocalMachine {
  readonly #chromesUrl: string;
  #chromeId: Promise<string> | undefined;
  #stopped = Promise.withResolvers<undefined>();

  constructor(chromesUrl: string) {
    this.#chromesUrl = chromesUrl;
  }

  get running() {
    return this.#chromeId !== undefined;
  }

  start({ env }: ContainerStartupOptions) {
    this.#stopped = Promise.withResolvers<undefined>();
    this.#chromeId = startChrome(this.#chromesUrl, env);
  }

  monitor() {
    return this.#stopped.promise;
  }

  // oxlint-disable-next-line class-methods-use-this
  setInactivityTimeout() {
    return Promise.resolve();
  }

  async destroy() {
    const chromeId = this.#chromeId;
    this.#chromeId = undefined;
    this.#stopped.resolve(undefined);
    if (chromeId === undefined) {
      return;
    }
    const response = await fetch(
      new URL(chromeRouteOf(await chromeId), this.#chromesUrl),
      { method: "DELETE" }
    );
    await response.body?.cancel();
  }

  getTcpPort() {
    return {
      fetch: async (url: string, init?: RequestInit) => {
        if (this.#chromeId === undefined) {
          throw new Error("the local Chrome does not run");
        }
        const id = await this.#chromeId;
        return new URL(url).pathname === versionPath
          ? await fetch(new URL(versionRouteOf(id), this.#chromesUrl), init)
          : await connectToChrome(this.#chromesUrl, id);
      },
    };
  }
}
