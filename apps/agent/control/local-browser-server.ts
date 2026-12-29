import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import nodePath from "node:path";

import {
  isLocalBrowserRunAction,
  localBrowserRun,
} from "@repo/billy-page/bench/local-browser-run";
import type { LocalBrowserRunOptions } from "@repo/billy-page/bench/local-browser-run";
import { Effect } from "effect";

import { readBody, sendJson } from "./fake-http.ts";
import { fakePageMarkdownAnswerOf } from "./fake-page-markdown.ts";

const picturesFolderVariable = "LOCAL_BROWSER_PICTURES";

const pictureKeeper = () => {
  const chosen = process.env[picturesFolderVariable];
  if (chosen === undefined) {
    return;
  }
  const folder = nodePath.resolve(process.env["INIT_CWD"] ?? ".", chosen);
  mkdirSync(folder, { recursive: true });
  let count = 0;
  return (answer: Buffer) => {
    const { result }: { result: { screenshot: string } } = JSON.parse(
      answer.toString("utf-8")
    );
    count += 1;
    writeFileSync(
      nodePath.join(folder, `picture-${count}.jpg`),
      Buffer.from(result.screenshot, "base64")
    );
  };
};

const sendPageMarkdown = async (
  request: IncomingMessage,
  response: ServerResponse
) => {
  const { url } = (await readBody(request)) as { readonly url: string };
  const answer = fakePageMarkdownAnswerOf(url);
  if (answer === undefined) {
    sendJson(response, 501, {
      success: false,
      error: "The local browser reads only the test site",
    });
    return;
  }
  sendJson(response, 200, answer);
};

export const startLocalBrowser = Effect.fnUntraced(
  function* startLocalBrowser() {
    const browser = yield* Effect.acquireRelease(
      Effect.sync(localBrowserRun),
      ({ close }) => Effect.promise(close)
    );
    const keepPicture = pictureKeeper();
    const answer = async (
      request: IncomingMessage,
      response: ServerResponse
    ) => {
      const action = (request.url ?? "").slice(1);
      if (action === "markdown") {
        await sendPageMarkdown(request, response);
        return;
      }
      if (!isLocalBrowserRunAction(action)) {
        sendJson(response, 501, {
          success: false,
          error: `The local browser has no action ${action}`,
        });
        return;
      }
      try {
        const drawn = await browser.quickAction(
          action,
          (await readBody(request)) as LocalBrowserRunOptions
        );
        response.writeHead(drawn.status, Object.fromEntries(drawn.headers));
        const bytes = Buffer.from(await drawn.arrayBuffer());
        if (action === "snapshot") {
          keepPicture?.(bytes);
        }
        response.end(bytes);
      } catch (error) {
        sendJson(response, 500, { success: false, error: String(error) });
      }
    };
    const server = createServer((request, response) => {
      void answer(request, response);
    });
    return yield* Effect.acquireRelease(
      Effect.promise(async () => {
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const address = server.address();
        if (typeof address !== "object" || address === null) {
          throw new Error("The local browser has no port");
        }
        return `http://127.0.0.1:${address.port}`;
      }),
      () =>
        Effect.promise(async () => {
          server.closeAllConnections();
          server.close();
          await once(server, "close");
        })
    );
  }
);
