import { env } from "cloudflare:test";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { BrowserEngine } from "../src/browser/browser-engine.ts";
import type { BrowserSession } from "../src/browser/browser-engine.ts";
import type { BrowserFailed } from "../src/browser/browser-failed.ts";
import { computerEngine } from "../src/browser/computer-engine.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { fakeMachineOf } from "./fake-machine.ts";

const visitor = { locale: "pl-PL", timeZone: "Europe/Warsaw" };

const withBrowserOf = (
  owner: string,
  use: (session: BrowserSession) => Effect.Effect<unknown, BrowserFailed>
) =>
  Effect.runPromise(
    BrowserEngine.pipe(
      Effect.flatMap((engine) => engine.open(visitor)),
      Effect.flatMap(use),
      Effect.scoped,
      Effect.as("done"),
      Effect.catchTag("BrowserFailed", ({ reason }) => Effect.succeed(reason)),
      Effect.provide(
        computerEngine(env.OWNER_COMPUTER, OwnerIdSchema.make(owner), [])
      )
    )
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
});
