import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  CdpCommand,
  CdpConnection,
} from "../../src/browser/cdp-connection.ts";
import { PageWatch } from "../../src/browser/page-watch.ts";

const pageUrl = "https://site.test/";

class FakeChrome {
  shown = "first page";
  captures = 0;
  attached = 0;
  detached: unknown[] = [];
  hangsOn: string | undefined;

  send({ method, params, sessionId }: CdpCommand): Promise<unknown> {
    switch (method) {
      case "Target.attachToTarget": {
        this.attached += 1;
        return Promise.resolve({ sessionId: `session-${this.attached}` });
      }
      case "Target.detachFromTarget": {
        this.detached.push(params?.["sessionId"]);
        return Promise.resolve({});
      }
      case "Page.captureScreenshot": {
        this.captures += 1;
        return sessionId === this.hangsOn
          ? Promise.withResolvers<unknown>().promise
          : Promise.resolve({ data: btoa(this.shown) });
      }
      default: {
        return Promise.resolve({
          currentIndex: 0,
          entries: [{ id: 1, url: pageUrl, title: "Site" }],
        });
      }
    }
  }
}

const watchOf = (chrome: FakeChrome) =>
  new PageWatch(chrome as unknown as CdpConnection, "page");

const textOf = (picture: { readonly jpeg?: Uint8Array } | null) =>
  picture?.jpeg === undefined
    ? undefined
    : new TextDecoder().decode(picture.jpeg);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("scheduler", {
    wait: (millis: number, options?: { readonly signal?: AbortSignal }) => {
      const { promise, resolve, reject } = Promise.withResolvers<undefined>();
      setTimeout(resolve, millis);
      options?.signal?.addEventListener("abort", () =>
        reject(new Error("aborted"))
      );
      return promise;
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const after = async <Value>(millis: number, work: Promise<Value>) => {
  await vi.advanceTimersByTimeAsync(millis);
  return await work;
};

describe("The watch of a page", () => {
  it("gives a picture at once, and the next one when the page changes", async () => {
    const chrome = new FakeChrome();
    const watch = watchOf(chrome);
    const first = await after(0, watch.next({ waitMillis: 2000 }));
    expect(textOf(first)).toBe("first page");
    expect(first?.url).toBe(pageUrl);

    const next = watch.next({
      seenPictureId: first?.pictureId,
      waitMillis: 2000,
    });
    await vi.advanceTimersByTimeAsync(1000);
    chrome.shown = "second page";
    expect(textOf(await after(250, next))).toBe("second page");
  });

  it("says that the page is the same with no picture, and with the time of the last look", async () => {
    const chrome = new FakeChrome();
    const watch = watchOf(chrome);
    const first = await after(0, watch.next({ waitMillis: 2000 }));

    const same = await after(
      2000,
      watch.next({ seenPictureId: first?.pictureId, waitMillis: 2000 })
    );
    expect(same).toMatchObject({ pictureId: first?.pictureId });
    expect(same).not.toHaveProperty("jpeg");
    expect(same?.takenAtMillis).toBeGreaterThan(first?.takenAtMillis ?? 0);
    expect(chrome.captures).toBeLessThanOrEqual(9);
  });

  it("takes one picture for all who wait", async () => {
    const chrome = new FakeChrome();
    const watch = watchOf(chrome);
    const pictures = await after(
      0,
      Promise.all([
        watch.next({ waitMillis: 2000 }),
        watch.next({ waitMillis: 2000 }),
      ])
    );
    expect(pictures[0]).toBe(pictures[1]);
    expect(chrome.captures).toBe(1);
  });

  it("never waits longer than asked, and starts again on a new session when a picture hangs", async () => {
    const chrome = new FakeChrome();
    chrome.hangsOn = "session-1";
    const watch = watchOf(chrome);
    expect(await after(2000, watch.next({ waitMillis: 2000 }))).toBeNull();

    const failed = watch.next({ waitMillis: 2000 }).catch(() => "failed");
    expect(await after(1000, failed)).toBe("failed");
    expect(chrome.detached).toEqual(["session-1"]);

    const recovered = await after(250, watch.next({ waitMillis: 2000 }));
    expect(textOf(recovered)).toBe("first page");
    expect(chrome.attached).toBe(2);
  });
});
