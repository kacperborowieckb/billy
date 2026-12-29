import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

import type { FakeBillyBehavior } from "./fake-billy.ts";
import { createFakeWorld } from "./setup-in-fake-world.ts";

const instance = "billy-one";

let folder = "";

beforeEach(() => {
  folder = mkdtempSync(nodePath.join(tmpdir(), "billy-chrome-test-"));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

const setUpWith = async (chrome: NonNullable<FakeBillyBehavior["chrome"]>) => {
  const world = createFakeWorld({ billy: { chrome } });
  return { world, ...(await world.setUp({ folder })) };
};

const deploysOf = (world: ReturnType<typeof createFakeWorld>) =>
  world.wrangler.runs.filter(({ args }) => args[0] === "deploy");

it("deploys Billy with his computer one time, and prepares Chrome after he is alive", async () => {
  const { world, failure, output } = await setUpWith("ready");

  expect(failure).toBeUndefined();
  expect(deploysOf(world)).toHaveLength(1);
  expect(deploysOf(world)[0]?.config.vars["BROWSER_ENGINE"]).toBe("computer");
  expect(world.workerOf(instance)?.container).toBeDefined();
  expect(output.indexOf("Billy is alive.")).toBeLessThan(
    output.indexOf("Billy has his own Chrome.")
  );
});

it("asks again when the connection is cut while Chrome is prepared", async () => {
  const { failure, output } = await setUpWith("cut");

  expect(failure).toBeUndefined();
  expect(output).toContain("Billy has his own Chrome.");
});

it("asks again when the new address does not answer the Chrome step yet", async () => {
  const { failure, output } = await setUpWith("not-found-first");

  expect(failure).toBeUndefined();
  expect(output).toContain("Billy has his own Chrome.");
});

it("says why when the Chrome step stays at 404", async () => {
  const { failure } = await setUpWith("not-found");

  expect(failure).toContain("Billy did not make his Chrome ready (404).");
  expect(failure).toContain("Billy himself works.");
});

it("says that Billy works when Chrome is not ready", async () => {
  const { failure, output } = await setUpWith("failed");

  expect(output).toContain("Billy is alive.");
  expect(failure).toContain("Chrome could not be installed");
  expect(failure).toContain("Billy himself works.");
  expect(failure).toContain("run ./billy setup --name billy-one again");
});

it("deploys again when a different tool removed the link to the container", async () => {
  const world = createFakeWorld();
  await world.setUp({ folder });
  world.changeWorker(
    instance,
    ({ container: _container, ...worker }) => worker
  );

  const { failure } = await world.setUp({ folder });

  expect(failure).toBeUndefined();
  expect(world.workerOf(instance)?.container).toBeDefined();
});
