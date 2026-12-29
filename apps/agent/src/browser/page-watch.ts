import type { NextPicture, WatchedPicture } from "./browser-engine.ts";
import { BrowserFailed } from "./browser-failed.ts";
import type { CdpConnection } from "./cdp-connection.ts";
import { pageScreenshotOf } from "./page-screenshot.ts";
import { attachTo } from "./page-target.ts";
import { TabHistory } from "./tab-history.ts";

const pictureGapMillis = 250;
const longestTakeMillis = 3000;

type TakenPicture = Required<WatchedPicture>;

const areSameBytes = (left: Uint8Array, right: Uint8Array) =>
  left.byteLength === right.byteLength &&
  left.every((byte, index) => byte === right[index]);

const takeIsTooLong = async (): Promise<never> => {
  await scheduler.wait(longestTakeMillis);
  throw new BrowserFailed({
    reason: "timed_out",
    detail: "the page gave no picture for the live view in time",
  });
};

export class PageWatch {
  readonly #connection: CdpConnection;
  readonly #targetId: string;
  readonly #watchId = crypto.randomUUID();
  #sessionId: Promise<string> | undefined;
  #taking: Promise<TakenPicture> | undefined;
  #last: TakenPicture | undefined;
  #pictureCount = 0;
  #startedAtMillis = 0;

  constructor(connection: CdpConnection, targetId: string) {
    this.#connection = connection;
    this.#targetId = targetId;
  }

  async next({
    seenPictureId,
    waitMillis,
  }: NextPicture): Promise<WatchedPicture | null> {
    const wait = new AbortController();
    const waitIsOver = scheduler
      .wait(waitMillis, { signal: wait.signal })
      .then(() => null);
    try {
      return await this.#newerThan(seenPictureId, waitIsOver);
    } finally {
      waitIsOver.catch(() => null);
      wait.abort();
    }
  }

  async #newerThan(
    seenPictureId: string | undefined,
    waitIsOver: Promise<null>
  ): Promise<WatchedPicture | null> {
    let unchanged: WatchedPicture | null = null;
    while (true) {
      // oxlint-disable-next-line no-await-in-loop
      const taken = await Promise.race([this.#takeOnce(), waitIsOver]);
      if (taken === null) {
        return unchanged;
      }
      if (taken.pictureId !== seenPictureId) {
        return taken;
      }
      const { jpeg: _seen, ...rest } = taken;
      unchanged = rest;
    }
  }

  #takeOnce() {
    if (this.#taking === undefined) {
      const taking = this.#take().finally(() => {
        this.#taking = undefined;
      });
      taking.catch(() => null);
      this.#taking = taking;
    }
    return this.#taking;
  }

  async #take(): Promise<TakenPicture> {
    await scheduler.wait(
      Math.max(0, this.#startedAtMillis + pictureGapMillis - Date.now())
    );
    this.#startedAtMillis = Date.now();
    const { jpeg, takenAtMillis, url } = await this.#captured();
    if (this.#last === undefined || !areSameBytes(this.#last.jpeg, jpeg)) {
      this.#pictureCount += 1;
    }
    this.#last = {
      pictureId: `${this.#watchId}-${this.#pictureCount}`,
      url,
      takenAtMillis,
      jpeg,
    };
    return this.#last;
  }

  async #captured() {
    this.#sessionId ??= attachTo(this.#connection, this.#targetId);
    const attached = this.#sessionId;
    const capture = this.#captureOn(attached);
    capture.catch(() => null);
    try {
      return await Promise.race([capture, takeIsTooLong()]);
    } catch (error) {
      this.#sessionId = undefined;
      this.#leave(attached).catch(() => null);
      throw error;
    }
  }

  async #captureOn(attached: Promise<string>) {
    const sessionId = await attached;
    const send = (method: string, params: Record<string, unknown> = {}) =>
      this.#connection.send({ method, params, sessionId });
    const jpeg = await pageScreenshotOf(send);
    const takenAtMillis = Date.now();
    const { url } = await new TabHistory(send).currentPage();
    return { jpeg, takenAtMillis, url };
  }

  async #leave(attached: Promise<string>) {
    await this.#connection.send({
      method: "Target.detachFromTarget",
      params: { sessionId: await attached },
    });
  }
}
