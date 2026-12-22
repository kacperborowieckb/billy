import { Schema } from "effect";

import type { VisitorSettings } from "./browser-tab.ts";

export interface Engine {
  readonly connect: () => Promise<WebSocket>;
  readonly visitor?: VisitorSettings;
}

const VersionSchema = Schema.Struct({ webSocketDebuggerUrl: Schema.String });
const BrowserRunSessionSchema = Schema.Struct({ sessionId: Schema.String });

const readyAttempts = 120;
const readyRetryMillis = 500;
const readyTimeoutMillis = 1500;
const browserRunKeepAliveMillis = 120_000;

const socketOf = (response: Response) => {
  if (response.webSocket === null) {
    throw new Error(`The browser refused the connection: ${response.status}`);
  }
  return response.webSocket;
};

const debuggerPathOf = async (port: Fetcher) => {
  const response = await port.fetch("http://localhost/json/version", {
    signal: AbortSignal.timeout(readyTimeoutMillis),
  });
  const { webSocketDebuggerUrl } = Schema.decodeUnknownSync(VersionSchema)(
    await response.json()
  );
  return new URL(webSocketDebuggerUrl).pathname;
};

const waitForDebuggerPath = async (port: Fetcher) => {
  let lastError: unknown;
  for (let attempt = 0; attempt < readyAttempts; attempt += 1) {
    try {
      // oxlint-disable-next-line no-await-in-loop
      return await debuggerPathOf(port);
    } catch (error) {
      lastError = error;
      // oxlint-disable-next-line no-await-in-loop
      await scheduler.wait(readyRetryMillis);
    }
  }
  throw new Error("Chrome did not start", { cause: lastError });
};

export const connectToChrome = async (port: Fetcher) => {
  const path = await waitForDebuggerPath(port);
  return socketOf(
    await port.fetch(`http://localhost${path}`, {
      headers: { Upgrade: "websocket" },
    })
  );
};

const browserRunVisitor: VisitorSettings = {
  locale: "pl-PL",
  timeZone: "Europe/Warsaw",
  userAgent:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
  width: 1280,
  height: 800,
};

export const browserRunEngine = (browser: BrowserRun): Engine => ({
  visitor: browserRunVisitor,
  connect: async () => {
    const acquired = await browser.fetch(
      `https://localhost/v1/devtools/browser?keep_alive=${browserRunKeepAliveMillis}`,
      { method: "POST" }
    );
    if (!acquired.ok) {
      throw new Error(
        `Browser Run gave no session: ${acquired.status} ${await acquired.text()}`
      );
    }
    const { sessionId } = Schema.decodeUnknownSync(BrowserRunSessionSchema)(
      await acquired.json()
    );
    return socketOf(
      await browser.fetch(
        `https://localhost/v1/devtools/browser/${sessionId}`,
        { headers: { Upgrade: "websocket" } }
      )
    );
  },
});
