import {
  createExecutionContext,
  createScheduledController,
  env,
  runInDurableObject,
  waitOnExecutionContext,
} from "cloudflare:test";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BrowserEngine } from "../src/browser/browser-engine.ts";
import {
  chromeSnapshotKey,
  chromeSnapshotMaxAgeMillis,
} from "../src/browser/chrome-snapshots.ts";
import { computerEngine } from "../src/browser/computer-engine.ts";
import { chromeSnapshotKeeperOf } from "../src/browser/owner-computer.ts";
import { edge } from "../src/edge/edge.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { fakeMachineOf, loseSnapshots } from "./fake-machine.ts";

const keeper = fakeMachineOf("chrome-snapshot-keeper");

const useBrowserOf = (owner: string) =>
  Effect.runPromise(
    BrowserEngine.pipe(
      Effect.flatMap((engine) =>
        engine.open(
          { locale: "pl-PL", timeZone: "Europe/Warsaw" },
          () => Effect.void
        )
      ),
      Effect.scoped,
      Effect.as("done"),
      Effect.catchTag("BrowserFailed", ({ message }) =>
        Effect.succeed(message)
      ),
      Effect.provide(
        computerEngine(env.OWNER_COMPUTER, OwnerIdSchema.make(owner), [])
      )
    )
  );

const snapshotsUsedBy = (owner: string) =>
  fakeMachineOf(owner).starts.map(({ containerSnapshot }) => containerSnapshot);

const forgetSnapshot = () =>
  runInDurableObject(chromeSnapshotKeeperOf(env), async (_, { storage }) => {
    await storage.deleteAll();
  });

const runHourlyCron = async (instance: object = {}) => {
  const context = createExecutionContext();
  await edge.scheduled(
    createScheduledController(),
    { ...env, ...instance },
    context
  );
  await waitOnExecutionContext(context);
};

const prepareChrome = (
  instance: object = {},
  token: string = env.OPERATOR_TOKEN
) =>
  edge.fetch(
    new Request("https://agent.test/operator/chrome/prepare", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }),
    { ...env, ...instance },
    createExecutionContext()
  );

beforeEach(async () => {
  await forgetSnapshot();
  keeper.installs = 0;
  keeper.installFailure = undefined;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the snapshot of the machine with Chrome", () => {
  it("is made one time for two Owners who need it at the same time", async () => {
    expect(
      await Promise.all([useBrowserOf("first"), useBrowserOf("second")])
    ).toEqual(["done", "done"]);

    expect(keeper.installs).toBe(1);
    expect(keeper.running).toBe(false);
    expect(snapshotsUsedBy("first")).toEqual(snapshotsUsedBy("second"));
  });

  it("is made again when Cloudflare has lost it, and the session goes on", async () => {
    await useBrowserOf("lost-before");
    loseSnapshots();

    expect(await useBrowserOf("lost")).toBe("done");

    const [lost, made] = snapshotsUsedBy("lost");
    expect(made).toBeDefined();
    expect(made).not.toEqual(lost);
    expect(keeper.installs).toBe(2);
    expect(fakeMachineOf("lost").running).toBe(false);
  });

  it("is made again when the recipe of the machine changes", async () => {
    await useBrowserOf("recipe-before");
    await runInDurableObject(
      chromeSnapshotKeeperOf(env),
      async (_, { storage }) => {
        const kept = await storage.get<object>(chromeSnapshotKey);
        await storage.put(chromeSnapshotKey, { ...kept, recipe: "earlier" });
      }
    );

    await useBrowserOf("recipe-after");

    expect(keeper.installs).toBe(2);
  });

  it("gives the reason when Chrome cannot be installed, and the next session tries again", async () => {
    keeper.installFailure = "no network";

    expect(await useBrowserOf("no-install")).toContain("no network");
    expect(keeper.running).toBe(false);
    expect(fakeMachineOf("no-install").starts).toHaveLength(0);

    keeper.installFailure = undefined;
    expect(await useBrowserOf("no-install")).toBe("done");
  });
});

describe("the hourly renewal", () => {
  it("makes a missing snapshot, keeps a fresh one, and renews an old one", async () => {
    await runHourlyCron();
    expect(keeper.installs).toBe(1);
    await runHourlyCron();
    expect(keeper.installs).toBe(1);

    const later = Date.now() + chromeSnapshotMaxAgeMillis;
    vi.useFakeTimers({ toFake: ["Date"], now: later });
    expect(await useBrowserOf("old-snapshot")).toBe("done");
    expect(keeper.installs).toBe(1);
    await runHourlyCron();
    expect(keeper.installs).toBe(2);
  });

  it("keeps the old snapshot when the renewal fails", async () => {
    await runHourlyCron();
    vi.useFakeTimers({
      toFake: ["Date"],
      now: Date.now() + chromeSnapshotMaxAgeMillis,
    });
    keeper.installFailure = "no network";
    await runHourlyCron();

    expect(await useBrowserOf("kept-snapshot")).toBe("done");
  });

  it("starts no machine for browser-run", async () => {
    await runHourlyCron({ BROWSER_ENGINE: "browser-run" });
    expect(keeper.installs).toBe(0);
  });
});

describe("the Operator route that prepares Chrome", () => {
  it("answers when the snapshot is ready", async () => {
    const response = await prepareChrome();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ chrome: "ready" });
    expect(keeper.installs).toBe(1);
  });

  it("answers not-used for browser-run", async () => {
    const response = await prepareChrome({ BROWSER_ENGINE: "browser-run" });
    expect(await response.json()).toEqual({ chrome: "not-used" });
    expect(keeper.installs).toBe(0);
  });

  it("gives the reason of a failure", async () => {
    keeper.installFailure = "no network";
    const response = await prepareChrome();
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "Chrome could not be installed: no network",
    });
  });

  it("starts no machine for a wrong token", async () => {
    const response = await prepareChrome({}, "wrong");

    expect(response.status).toBe(401);
    expect(keeper.installs).toBe(0);
  });
});
