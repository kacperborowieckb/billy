import { RpcTarget } from "cloudflare:workers";

import type { LookOptions, NextPicture } from "./browser-engine.ts";
import { browserAnswerOf } from "./browser-session-rpc.ts";
import type { BrowserSessionRpc } from "./browser-session-rpc.ts";
import type { BrowserStep } from "./browser-step.ts";
import type { BrowserTab } from "./browser-tab.ts";
import type { SendClick, ValueHold } from "./send-click.ts";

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

  nextPicture(next: NextPicture) {
    return browserAnswerOf(() => this.#tab.nextPicture(next));
  }

  run(step: BrowserStep) {
    return browserAnswerOf(async () => {
      await this.#tab.run(step);
      return null;
    });
  }

  holdValues(hold: ValueHold) {
    return browserAnswerOf(async () => {
      await this.#tab.holdValues(hold);
      return null;
    });
  }

  send(click: SendClick) {
    return browserAnswerOf(() => this.#tab.send(click));
  }
}
