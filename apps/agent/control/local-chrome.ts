import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

import { Effect, Schema } from "effect";

import {
  chromeRouteOf,
  chromesRoute,
  ChromeStartSchema,
  connectionRouteOf,
  MessagesSchema,
  versionRouteOf,
} from "../browser-trial/local-chrome/local-chrome-contract.ts";
import { readBody, sendJson } from "./fake-http.ts";
import { startLocalServer } from "./local-server.ts";

const VersionSchema = Schema.Struct({ webSocketDebuggerUrl: Schema.String });

type ChromeStart = typeof ChromeStartSchema.Type;

const chromeCommand =
  process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    : "google-chrome-stable";

const devtoolsLine = /^DevTools listening on ws:\/\/(?<host>[^/]+)\//u;

const killGroupOf = ({ pid, exitCode, signalCode }: ChildProcess) => {
  if (pid !== undefined && exitCode === null && signalCode === null) {
    process.kill(-pid, "SIGKILL");
  }
};

const removeAll = { recursive: true, force: true, maxRetries: 5 };

const hostRulesOf = ({ hosts, port }: TestSites) =>
  [
    ...hosts.map((host) => `MAP ${host}:80 127.0.0.1:${port}`),
    "MAP * ~NOTFOUND",
    "EXCLUDE 127.0.0.1",
  ].join(", ");

const secureOriginsOf = ({ hosts }: TestSites) =>
  hosts.map((host) => `http://${host}`).join(",");

const devtoolsHostOf = async (output: NodeJS.ReadableStream) => {
  for await (const line of createInterface({ input: output })) {
    const host = devtoolsLine.exec(line)?.groups?.["host"];
    if (host !== undefined) {
      output.resume();
      return host;
    }
  }
  throw new Error("Google Chrome ended before it opened its DevTools");
};

interface TestSites {
  readonly hosts: readonly string[];
  readonly port: number;
}

export const realWeb = "web";

type ReachedSites = TestSites | typeof realWeb;

const reachFlagsOf = (sites: ReachedSites) =>
  sites === realWeb
    ? []
    : [
        `--host-resolver-rules=${hostRulesOf(sites)}`,
        `--unsafely-treat-insecure-origin-as-secure=${secureOriginsOf(sites)}`,
      ];

const launchChrome = async (
  sites: ReachedSites,
  { timeZone, locale }: ChromeStart
) => {
  const profile = await mkdtemp(path.join(tmpdir(), "billy-local-chrome-"));
  const chrome = spawn(
    chromeCommand,
    [
      "--headless=new",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-features=Reporting",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      `--lang=${locale}`,
      `--accept-lang=${locale}`,
      "--window-size=1366,900",
      ...reachFlagsOf(sites),
      "about:blank",
    ],
    {
      env: { ...process.env, TZ: timeZone },
      stdio: ["ignore", "ignore", "pipe"],
      detached: true,
    }
  );
  const ended = once(chrome, "close");
  const endAtExit = () => {
    killGroupOf(chrome);
    rmSync(profile, removeAll);
  };
  process.once("exit", endAtExit);
  const end = async () => {
    chrome.kill();
    await ended.catch(() => null);
    await rm(profile, removeAll);
    process.off("exit", endAtExit);
  };
  let ending: Promise<void> | undefined;
  const close = () => {
    ending ??= end();
    return ending;
  };
  try {
    const host = await Promise.race([
      devtoolsHostOf(chrome.stderr),
      ended.then(() => {
        throw new Error("Google Chrome did not start");
      }),
    ]);
    return { host, close };
  } catch (error) {
    await close();
    throw error;
  }
};

type LocalChrome = Awaited<ReturnType<typeof launchChrome>>;

const versionOf = async ({ host }: LocalChrome) => {
  const response = await fetch(`http://${host}/json/version`);
  return Schema.decodeUnknownSync(VersionSchema)(await response.json());
};

const passMessagesOf = async (
  chrome: LocalChrome,
  response: ServerResponse
) => {
  const { webSocketDebuggerUrl } = await versionOf(chrome);
  const socket = new WebSocket(webSocketDebuggerUrl);
  await once(socket, "open");
  socket.addEventListener("message", ({ data }) => {
    response.write(`${data}\n`);
  });
  socket.addEventListener("close", () => response.end());
  response.once("close", () => socket.close());
  response.writeHead(200, { "Content-Type": "application/x-ndjson" });
  response.write("\n");
  return socket;
};

class LocalChromes {
  readonly #sites: ReachedSites;
  readonly #running = new Map<string, LocalChrome>();
  readonly #connections = new Map<string, WebSocket>();

  constructor(sites: ReachedSites) {
    this.#sites = sites;
  }

  async closeAll() {
    await Promise.all([...this.#running.keys()].map((id) => this.#close(id)));
  }

  async answer(request: IncomingMessage, response: ServerResponse) {
    const { method, url = "" } = request;
    if (method === "POST" && url === chromesRoute) {
      const id = await this.#start(
        Schema.decodeUnknownSync(ChromeStartSchema)(await readBody(request))
      );
      sendJson(response, 200, { id });
      return;
    }
    const [id = "", , connectionId = ""] = url
      .slice(chromeRouteOf("").length)
      .split("/");
    const chrome = this.#running.get(id);
    if (chrome === undefined) {
      sendJson(response, 404, { error: "This Chrome does not run" });
      return;
    }
    switch (`${method} ${url}`) {
      case `DELETE ${chromeRouteOf(id)}`: {
        await this.#close(id);
        sendJson(response, 200, {});
        break;
      }
      case `GET ${versionRouteOf(id)}`: {
        sendJson(response, 200, await versionOf(chrome));
        break;
      }
      case `GET ${connectionRouteOf(id, connectionId)}`: {
        this.#connections.set(
          connectionId,
          await passMessagesOf(chrome, response)
        );
        break;
      }
      case `POST ${connectionRouteOf(id, connectionId)}`: {
        const messages = Schema.decodeUnknownSync(MessagesSchema)(
          await readBody(request)
        );
        for (const message of messages) {
          this.#connections.get(connectionId)?.send(message);
        }
        sendJson(response, 200, {});
        break;
      }
      default: {
        sendJson(response, 404, { error: "Not found" });
      }
    }
  }

  async #start(options: ChromeStart) {
    const chrome = await launchChrome(this.#sites, options);
    const id = randomUUID();
    this.#running.set(id, chrome);
    return id;
  }

  async #close(id: string) {
    await this.#running.get(id)?.close();
    this.#running.delete(id);
  }
}

export const startLocalChromes = Effect.fnUntraced(function* startLocalChromes(
  sites: ReachedSites
) {
  const chromes = yield* Effect.acquireRelease(
    Effect.sync(() => new LocalChromes(sites)),
    (running) => Effect.promise(() => running.closeAll())
  );
  const port = yield* startLocalServer(async (request, response) => {
    try {
      await chromes.answer(request, response);
    } catch (error) {
      sendJson(response, 500, { error: String(error) });
    }
  });
  return `http://127.0.0.1:${port}`;
});
