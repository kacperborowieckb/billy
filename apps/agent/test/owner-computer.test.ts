import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { BrowserEngine } from "../src/browser/browser-engine.ts";
import type {
  BrowserSession,
  RecordMachineTime,
} from "../src/browser/browser-engine.ts";
import type { BrowserFailed } from "../src/browser/browser-failed.ts";
import { computerEngine } from "../src/browser/computer-engine.ts";
import { keepMachineOn } from "../src/browser/start-chrome-machine.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { fakeMachineOf } from "./fake-machine.ts";

const visitor = { locale: "pl-PL", timeZone: "Europe/Warsaw" };

const withBrowserOf = (
  owner: string,
  use: (session: BrowserSession) => Effect.Effect<unknown, BrowserFailed>,
  {
    signal,
    recordMachineTime = () => Effect.void,
  }: {
    readonly signal?: AbortSignal;
    readonly recordMachineTime?: RecordMachineTime;
  } = {}
) =>
  Effect.runPromise(
    BrowserEngine.pipe(
      Effect.flatMap((engine) => engine.open(visitor, recordMachineTime)),
      Effect.flatMap(use),
      Effect.scoped,
      Effect.as("done"),
      Effect.catchTag("BrowserFailed", ({ reason }) => Effect.succeed(reason)),
      Effect.provide(
        computerEngine(env.OWNER_COMPUTER, OwnerIdSchema.make(owner), [])
      )
    ),
    { signal }
  );

const heldBrowserOf = async (owner: string) => {
  const opened = Promise.withResolvers<null>();
  const released = Promise.withResolvers<null>();
  const result = withBrowserOf(owner, () =>
    Effect.promise(() => {
      opened.resolve(null);
      return released.promise;
    })
  );
  await opened.promise;
  return {
    result,
    release: async () => {
      released.resolve(null);
      await result;
    },
  };
};

const nothing = () => Effect.void;

describe("the Owner Computer", () => {
  it("gives its machine only the time zone and the language", async () => {
    await withBrowserOf("environment", nothing);

    expect(
      fakeMachineOf("environment").starts.map((options) => options.env)
    ).toStrictEqual([{ TZ: "Europe/Warsaw", BROWSER_LOCALE: "pl-PL" }]);
  });

  it("runs one machine for each session and destroys it at the end", async () => {
    const machine = fakeMachineOf("sessions");

    await withBrowserOf("sessions", () =>
      Effect.sync(() => expect(machine.running).toBe(true))
    );
    expect(machine.running).toBe(false);

    await withBrowserOf("sessions", nothing);
    expect(machine.starts).toHaveLength(2);
    expect(machine.running).toBe(false);
  });

  it("gives the reason of a failed step and destroys the machine", async () => {
    expect(
      await withBrowserOf("failed-step", (session) =>
        session.run({ _tag: "Back" })
      )
    ).toBe("no_earlier_page");
    expect(fakeMachineOf("failed-step").running).toBe(false);
  });

  it("destroys a machine on which Chrome does not start", async () => {
    const machine = fakeMachineOf("no-chrome");
    machine.chromeAnswers = false;

    expect(await withBrowserOf("no-chrome", nothing)).toBe(
      "engine_unavailable"
    );
    expect(machine.running).toBe(false);
  });

  it("names a dropped connection", async () => {
    const machine = fakeMachineOf("dropped");
    machine.dropsAt = "Page.getNavigationHistory";

    expect(
      await withBrowserOf("dropped", (session) => session.run({ _tag: "Back" }))
    ).toBe("connection_dropped");
    expect(machine.running).toBe(false);
  });

  it("lets a second session of one Owner wait for the first", async () => {
    const machine = fakeMachineOf("busy");
    const first = await heldBrowserOf("busy");
    const waiting = heldBrowserOf("busy");
    await scheduler.wait(50);
    expect(machine.starts).toHaveLength(1);

    await first.release();
    const second = await waiting;
    await second.release();
    expect(machine.starts).toHaveLength(2);
  });

  it("gives two Owners two machines at the same time", async () => {
    const first = await heldBrowserOf("owner-one");
    const second = await heldBrowserOf("owner-two");
    const machines = ["owner-one", "owner-two"].map(fakeMachineOf);

    expect(machines.map(({ running }) => running)).toStrictEqual([true, true]);
    expect(machines.map(({ starts }) => starts.length)).toStrictEqual([1, 1]);

    await first.release();
    expect(machines.map(({ running }) => running)).toStrictEqual([false, true]);
    await second.release();
  });

  it("ends at once for a caller that stops while the machine starts, and records the machine time", async () => {
    const machine = fakeMachineOf("stopped-start");
    machine.chromeAnswers = false;
    const recorded: number[] = [];
    const stop = new AbortController();
    const session = withBrowserOf("stopped-start", nothing, {
      signal: stop.signal,
      recordMachineTime: (millis) => Effect.sync(() => recorded.push(millis)),
    });
    await vi.waitFor(() => expect(machine.running).toBe(true));

    stop.abort();
    await expect(session).rejects.toThrow();
    expect(machine.running).toBe(false);
    expect(recorded).toHaveLength(1);
  });

  it("lets a caller stop while it waits, and starts no machine for it", async () => {
    const machine = fakeMachineOf("stopped-wait");
    const recorded: number[] = [];
    const first = await heldBrowserOf("stopped-wait");
    const stop = new AbortController();
    const waiting = withBrowserOf("stopped-wait", nothing, {
      signal: stop.signal,
      recordMachineTime: (millis) => Effect.sync(() => recorded.push(millis)),
    });
    await scheduler.wait(50);

    stop.abort();
    await expect(waiting).rejects.toThrow();
    expect(machine.running).toBe(true);
    expect(recorded).toEqual([]);

    await first.release();
    await withBrowserOf("stopped-wait", nothing);
    expect(machine.starts).toHaveLength(2);
  });

  it("destroys the machine when the Durable Object of its caller restarts", async () => {
    const machine = fakeMachineOf("cut-caller");
    const agent = env.PERSONAL_AGENT.getByName("cut-caller");
    await runInDurableObject(agent, async () => {
      const opened = Promise.withResolvers<null>();
      void withBrowserOf("cut-caller", () =>
        Effect.promise(() => {
          opened.resolve(null);
          return Promise.withResolvers<null>().promise;
        })
      ).catch(() => null);
      await opened.promise;
    });
    expect(machine.running).toBe(true);

    await runInDurableObject(agent, (_, state) => {
      state.abort("a deploy");
    }).catch(() => null);
    await vi.waitFor(() => expect(machine.running).toBe(false));
  });

  it("destroys a machine that outlives a restart of the Owner Computer", async () => {
    const machine = fakeMachineOf("cut-computer");
    const held = await heldBrowserOf("cut-computer");
    expect(machine.running).toBe(true);

    await runInDurableObject(
      env.OWNER_COMPUTER.getByName("cut-computer"),
      (_, state) => {
        state.abort("a restart");
      }
    ).catch(() => null);
    await vi.waitFor(() => expect(machine.running).toBe(false));
    await held.release();
  });

  it("asks the machine again and again to stay on while its session is open", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const machine = fakeMachineOf("kept-on");
      const stopKeeping = keepMachineOn(machine as unknown as Container);
      machine.running = true;
      vi.advanceTimersByTime(20_000);
      expect(machine.inactivityTimeoutMillis).toBe(60_000);

      machine.inactivityTimeoutMillis = 0;
      stopKeeping();
      vi.advanceTimersByTime(60_000);
      expect(machine.inactivityTimeoutMillis).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("destroys the machine of one Owner with its waiting sessions, and no other machine", async () => {
    const mine = await heldBrowserOf("destroyed");
    const waiting = withBrowserOf("destroyed", nothing);
    const other = await heldBrowserOf("kept");
    await scheduler.wait(50);

    await env.OWNER_COMPUTER.getByName("destroyed").destroyMachine();

    expect(fakeMachineOf("destroyed").running).toBe(false);
    expect(fakeMachineOf("destroyed").starts).toHaveLength(1);
    expect(await waiting).toBe("connection_dropped");
    expect(fakeMachineOf("kept").running).toBe(true);
    await mine.release();
    await other.release();
  });
});
