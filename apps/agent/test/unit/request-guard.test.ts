import { describe, expect, it } from "vitest";

import type {
  CdpConnection,
  CdpEvent,
} from "../../src/browser/cdp-connection.ts";
import { RequestGuard } from "../../src/browser/request-guard.ts";

const formPost = {
  url: "https://booking.test/book",
  postData: "name=Jan+Testowy",
};

const codePost = { url: "https://booking.test/code", postData: "code=482913" };

const guardedPage = async () => {
  const answers: string[] = [];
  const listeners: ((event: CdpEvent) => unknown)[] = [];
  const connection = {
    listen: (listener: (event: CdpEvent) => unknown) => {
      listeners.push(listener);
    },
    send: ({ method }: { readonly method: string }) => {
      if (method !== "Fetch.enable") {
        answers.push(method);
      }
      return Promise.resolve({});
    },
  } as unknown as CdpConnection;
  const guard = await RequestGuard.start(connection, [], "main");
  const post = async (request: typeof formPost) => {
    await listeners[0]?.({
      method: "Fetch.requestPaused",
      params: {
        requestId: "1",
        request: { ...request, method: "POST" },
        frameId: "main",
        resourceType: "Document",
      },
    } as CdpEvent);
    return answers.at(-1);
  };
  return { guard, post };
};

const sends = () => Promise.resolve();

describe(RequestGuard, () => {
  it("lets the code out one time, and never the form a second time", async () => {
    const { guard, post } = await guardedPage();
    const hold = { host: "booking.test", values: ["Jan Testowy"] };
    guard.holdValues(hold);
    guard.openGate(hold, sends);
    expect(await post(formPost)).toBe("Fetch.continueRequest");

    const holdWithCode = { ...hold, values: [...hold.values, "482913"] };
    guard.holdValues(holdWithCode);
    guard.openGate(holdWithCode, sends);

    expect(await post(formPost)).toBe("Fetch.failRequest");
    expect(await post(codePost)).toBe("Fetch.continueRequest");
    expect(await post(codePost)).toBe("Fetch.failRequest");
  });

  it("keeps the code from another host", async () => {
    const { guard, post } = await guardedPage();
    const hold = { host: "booking.test", values: ["482913"] };
    guard.holdValues(hold);
    guard.openGate(hold, sends);

    expect(await post({ ...codePost, url: "https://other.test/code" })).toBe(
      "Fetch.failRequest"
    );
  });
});
