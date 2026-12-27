import { Schema } from "effect";

import type { CdpConnection, CdpEvent } from "./cdp-connection.ts";
import { OpenSockets } from "./open-sockets.ts";

const isAttachedTarget = Schema.is(
  Schema.Struct({
    sessionId: Schema.String,
    waitingForDebugger: Schema.Boolean,
    targetInfo: Schema.Struct({ type: Schema.String }),
  })
);

const isDetachedTarget = Schema.is(Schema.Struct({ sessionId: Schema.String }));

const removeSendersThatNoRuleStops = `for (const [holder, name] of [
  [globalThis, "WebTransport"],
  [globalThis, "RTCPeerConnection"],
  [globalThis, "webkitRTCPeerConnection"],
  [globalThis, "WebSocketStream"],
  [globalThis.ServiceWorkerRegistration?.prototype, "backgroundFetch"],
]) {
  if (holder !== undefined) {
    Object.defineProperty(holder, name, { value: undefined, writable: false, configurable: false });
  }
}`;

const normalNetwork = {
  latency: 0,
  downloadThroughput: -1,
  uploadThroughput: -1,
};

const onlyWebRequests = {
  matchedNetworkConditions: [
    { ...normalNetwork, urlPattern: "http://*:*/*" },
    { ...normalNetwork, urlPattern: "https://*:*/*" },
    { ...normalNetwork, urlPattern: "", offline: true, packetLoss: 100 },
  ],
};

const attachBeforeItRuns = {
  autoAttach: true,
  waitForDebuggerOnStart: true,
  flatten: true,
};

const typesWithNoFrame = [
  { type: "service_worker" },
  { type: "shared_worker" },
  { type: "page" },
];

const typesWithPageScripts: ReadonlySet<string> = new Set(["page", "iframe"]);

const typeCoveredByItsPage = "worker";

export class SocketGuard {
  readonly #connection: CdpConnection;
  readonly #openSockets: OpenSockets;
  readonly #typesOfSessions = new Map<string, string>();
  #stopsSending = false;

  private constructor(connection: CdpConnection) {
    this.#connection = connection;
    this.#openSockets = new OpenSockets(connection);
  }

  static async start(connection: CdpConnection, pageSessionId: string) {
    const guard = new SocketGuard(connection);
    connection.listen((event) => guard.#observe(event));
    await Promise.all(guard.#prepare(pageSessionId, "page"));
    await connection.send({
      method: "Target.setAutoAttach",
      params: { ...attachBeforeItRuns, filter: typesWithNoFrame },
    });
    return guard;
  }

  async stopSending() {
    this.#stopsSending = true;
    await Promise.all(
      [...this.#typesOfSessions].map(([sessionId, type]) =>
        this.#stopSocketsOf(sessionId, type)
      )
    );
  }

  get #scriptOfNewPart() {
    return `${removeSendersThatNoRuleStops}\n${this.#openSockets.scriptOfNewPart}`;
  }

  #prepare(sessionId: string, type: string) {
    this.#typesOfSessions.set(sessionId, type);
    const send = (method: string, params: Record<string, unknown> = {}) =>
      this.#connection.send({ method, params, sessionId });
    return [
      ...(typesWithPageScripts.has(type)
        ? [
            send("Page.enable"),
            send("Page.addScriptToEvaluateOnNewDocument", {
              source: this.#scriptOfNewPart,
              runImmediately: true,
            }),
          ]
        : [
            send("Runtime.evaluate", {
              expression: this.#scriptOfNewPart,
            }),
          ]),
      send("Network.enable"),
      send("Target.setAutoAttach", attachBeforeItRuns),
      ...(this.#stopsSending
        ? [this.#refuseNewMessagesOf(sessionId, type)]
        : []),
    ];
  }

  async #stopSocketsOf(sessionId: string, type: string) {
    await this.#refuseNewMessagesOf(sessionId, type);
    try {
      await this.#openSockets.closeAllOf(sessionId);
    } catch (error) {
      if (this.#typesOfSessions.has(sessionId)) {
        throw error;
      }
    }
  }

  async #refuseNewMessagesOf(sessionId: string, type: string) {
    try {
      await this.#connection.send({
        method: "Network.emulateNetworkConditionsByRule",
        params: onlyWebRequests,
        sessionId,
      });
    } catch (error) {
      const isGone = !this.#typesOfSessions.has(sessionId);
      if (!isGone && type !== typeCoveredByItsPage) {
        throw error;
      }
    }
  }

  async #prepareAndRun(sessionId: string, type: string) {
    const prepared = this.#prepare(sessionId, type);
    const runs = this.#connection.send({
      method: "Runtime.runIfWaitingForDebugger",
      sessionId,
    });
    for (const { status } of await Promise.allSettled([...prepared, runs])) {
      if (status === "rejected" && this.#typesOfSessions.has(sessionId)) {
        console.warn(`A part of a page was not prepared: ${type}`);
      }
    }
  }

  async #observe(event: CdpEvent) {
    this.#openSockets.observe(event);
    const { method, params } = event;
    if (method === "Target.detachedFromTarget" && isDetachedTarget(params)) {
      this.#typesOfSessions.delete(params.sessionId);
      return;
    }
    if (
      method === "Target.attachedToTarget" &&
      isAttachedTarget(params) &&
      params.waitingForDebugger
    ) {
      await this.#prepareAndRun(params.sessionId, params.targetInfo.type);
    }
  }
}
