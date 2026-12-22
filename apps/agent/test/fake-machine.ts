import { Schema } from "effect";

const CommandSchema = Schema.fromJsonString(
  Schema.Struct({ id: Schema.Number, method: Schema.String })
);

const answers: Readonly<Record<string, unknown>> = {
  "Target.getTargets": { targetInfos: [{ targetId: "tab", type: "page" }] },
  "Target.attachToTarget": { sessionId: "session" },
  "Page.getFrameTree": { frameTree: { frame: { id: "frame" } } },
  "Page.getNavigationHistory": { currentIndex: 0, entries: [] },
};

export class FakeMachine {
  readonly owner: string | undefined;
  readonly images = { chrome: "chrome-image" };
  readonly starts: ContainerStartupOptions[] = [];
  running = false;
  chromeAnswers = true;
  stops = true;
  dropsAt: string | undefined;
  inactivityTimeoutMillis = 0;

  constructor(owner: string | undefined) {
    this.owner = owner;
  }

  start(options: ContainerStartupOptions) {
    this.starts.push(options);
    this.running = true;
  }

  destroy() {
    if (!this.stops) {
      return Promise.reject(new Error("the machine does not stop"));
    }
    this.running = false;
    return Promise.resolve();
  }

  setInactivityTimeout(millis: number) {
    this.inactivityTimeoutMillis = millis;
    return Promise.resolve();
  }

  getTcpPort() {
    return {
      fetch: (url: string) =>
        Promise.resolve(
          url.endsWith("/json/version")
            ? this.#version()
            : new Response(null, { status: 101, webSocket: this.#connect() })
        ),
    };
  }

  #version() {
    return this.chromeAnswers
      ? Response.json({ webSocketDebuggerUrl: "ws://localhost/devtools/one" })
      : new Response("starting", { status: 503 });
  }

  #connect() {
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    server.addEventListener("message", ({ data }) => {
      const { id, method } = Schema.decodeUnknownSync(CommandSchema)(data);
      if (method === this.dropsAt) {
        server.close(1011, "machine lost");
        return;
      }
      server.send(JSON.stringify({ id, result: answers[method] ?? {} }));
    });
    return client;
  }
}

const machines = new Map<string, FakeMachine>();

export const fakeMachineOf = (owner: string) => {
  const machine = machines.get(owner) ?? new FakeMachine(owner);
  machines.set(owner, machine);
  return machine;
};

export const runningMachineOf = (owner: string) => {
  const machine = fakeMachineOf(owner);
  machine.running = true;
  return machine;
};
