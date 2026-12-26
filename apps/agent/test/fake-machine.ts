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

const snapshotIds = new Set<string>();

let madeSnapshots = 0;

const makeSnapshot = () => {
  madeSnapshots += 1;
  const id = `snapshot-${madeSnapshots}`;
  snapshotIds.add(id);
  return Promise.resolve({ id, size: 1 });
};

export const loseSnapshots = () => {
  snapshotIds.clear();
};

export class FakeMachine {
  readonly owner: string | undefined;
  readonly starts: ContainerStartupOptions[] = [];
  running = false;
  chromeAnswers = true;
  stops = true;
  dropsAt: string | undefined;
  inactivityTimeoutMillis = 0;
  installs = 0;
  installFailure: string | undefined;
  readonly snapshotContainer = makeSnapshot;
  #stopped = Promise.withResolvers<undefined>();

  constructor(owner: string | undefined) {
    this.owner = owner;
  }

  start(options: ContainerStartupOptions) {
    this.starts.push(options);
    this.running = true;
    this.#stopped = Promise.withResolvers<undefined>();
    const snapshotId = options.containerSnapshot?.id;
    if (snapshotId !== undefined && !snapshotIds.has(snapshotId)) {
      this.#stop();
    }
  }

  monitor() {
    return this.#stopped.promise;
  }

  exec() {
    this.installs += 1;
    const failure = this.installFailure;
    return Promise.resolve({
      output: () =>
        Promise.resolve({
          exitCode: failure === undefined ? 0 : 1,
          stderr: new TextEncoder().encode(failure ?? "").buffer,
        }),
    });
  }

  destroy() {
    if (!this.stops) {
      return Promise.reject(new Error("the machine does not stop"));
    }
    this.#stop();
    return Promise.resolve();
  }

  setInactivityTimeout(millis: number) {
    this.inactivityTimeoutMillis = millis;
    return this.running
      ? Promise.resolve()
      : Promise.reject(new Error("the container is not running"));
  }

  getTcpPort() {
    const isOfThisStart = this.running;
    return {
      fetch: (url: string) => {
        if (!isOfThisStart) {
          return Promise.reject(new Error("Network connection lost."));
        }
        return Promise.resolve(
          url.endsWith("/json/version")
            ? this.#version()
            : new Response(null, { status: 101, webSocket: this.#connect() })
        );
      },
    };
  }

  #stop() {
    this.running = false;
    this.#stopped.resolve(undefined);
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
