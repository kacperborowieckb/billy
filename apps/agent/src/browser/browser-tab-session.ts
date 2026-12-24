import { RpcTarget } from "cloudflare:workers";

import type { LookOptions } from "./browser-engine.ts";
import { browserAnswerOf } from "./browser-session-rpc.ts";
import type { BrowserSessionRpc } from "./browser-session-rpc.ts";
import type { BrowserStep } from "./browser-step.ts";
import type { BrowserTab } from "./browser-tab.ts";

export class BrowserTabSession extends RpcTarget implements BrowserSessionRpc {
  readonly #tab: BrowserTab;

  constructor(tab: BrowserTab) {
    super();
    this.#tab = tab;
  }

  look(options: LookOptions) {
    return browserAnswerOf(() => this.#tab.look(options));
  }

  picture() {
    return browserAnswerOf(() => this.#tab.picture());
  }

  run(step: BrowserStep) {
    return browserAnswerOf(async () => {
      await this.#tab.run(step);
      return null;
    });
  }
}
