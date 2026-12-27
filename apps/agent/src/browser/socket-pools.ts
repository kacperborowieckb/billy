import { Schema } from "effect";

import { BrowserFailed } from "./browser-failed.ts";
import type { CdpConnection } from "./cdp-connection.ts";

const poolsPage = "chrome://net-internals/#sockets";

const readyPolls = 50;
const pollMillis = 100;

const TargetSchema = Schema.Struct({ targetId: Schema.String });
const SessionSchema = Schema.Struct({ sessionId: Schema.String });

const isTrue = Schema.is(
  Schema.Struct({ result: Schema.Struct({ value: Schema.Literal(true) }) })
);

const isReady = `location.origin === "chrome://net-internals" && document.readyState === "complete" && typeof chrome?.send === "function"`;

const flush = `(() => { chrome.send("flushSocketPools"); return true; })()`;

const cannotFlush = () =>
  new BrowserFailed({
    reason: "command_refused",
    detail: "Chrome cannot close its open connections before a send",
  });

export class SocketPools {
  readonly #connection: CdpConnection;
  readonly #targetId: string;
  readonly #sessionId: string;

  private constructor(
    connection: CdpConnection,
    targetId: string,
    sessionId: string
  ) {
    this.#connection = connection;
    this.#targetId = targetId;
    this.#sessionId = sessionId;
  }

  static async open(connection: CdpConnection) {
    const { targetId } = Schema.decodeUnknownSync(TargetSchema)(
      await connection.send({
        method: "Target.createTarget",
        params: { url: poolsPage, background: true },
      })
    );
    const { sessionId } = Schema.decodeUnknownSync(SessionSchema)(
      await connection.send({
        method: "Target.attachToTarget",
        params: { targetId, flatten: true },
      })
    );
    const pools = new SocketPools(connection, targetId, sessionId);
    await pools.#untilReady();
    return pools;
  }

  async closeAll() {
    if (!(await this.#answers(flush))) {
      throw cannotFlush();
    }
  }

  async leave() {
    try {
      await this.#connection.send({
        method: "Target.closeTarget",
        params: { targetId: this.#targetId },
      });
    } catch (error) {
      console.warn("The page of the open connections was not closed", error);
    }
  }

  async #untilReady() {
    for (let poll = 0; poll < readyPolls; poll += 1) {
      // oxlint-disable-next-line no-await-in-loop
      if (await this.#answers(isReady)) {
        return;
      }
      // oxlint-disable-next-line no-await-in-loop
      await scheduler.wait(pollMillis);
    }
    throw cannotFlush();
  }

  async #answers(expression: string) {
    return isTrue(
      await this.#connection.send({
        method: "Runtime.evaluate",
        params: { expression, returnByValue: true },
        sessionId: this.#sessionId,
      })
    );
  }
}
