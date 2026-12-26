import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { deleteInFakeAccount } from "../instance/delete-in-fake-account.ts";
import { fakeRelease, shippedWith } from "./fake-release.ts";
import type { InstanceConfig } from "./instance-config.ts";
import type { ShippedConfig } from "./release.ts";
import { createFakeWorld } from "./setup-in-fake-world.ts";

type World = ReturnType<typeof createFakeWorld>;

const instance = "billy-one";

let home = "";
let folder = "";

beforeEach(() => {
  home = mkdtempSync(nodePath.join(tmpdir(), "billy-chrome-test-"));
  folder = nodePath.join(home, instance);
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

const varOf = (world: World, name: string) => {
  const binding = world
    .workerOf(instance)
    ?.bindings.find((candidate) => candidate.name === name);
  return binding?.["text"] ?? binding?.["json"];
};

const engineOf = (world: World) => varOf(world, "BROWSER_ENGINE");

const deploysOf = (world: World) =>
  world.wrangler.runs.filter(({ args }) => args[0] === "deploy");

const chromeResources = (world: World) =>
  world
    .resources()
    .filter((line) => /^(?:container-application|image) /u.test(line));

const removeContainerLink = (world: World) => {
  world.changeWorker(
    instance,
    ({ container: _container, ...worker }) => worker
  );
};

const setEngine = (world: World, engine: string) => {
  world.changeWorker(instance, (worker) => ({
    ...worker,
    bindings: worker.bindings.map((binding) =>
      binding.name === "BROWSER_ENGINE" ? { ...binding, text: engine } : binding
    ),
  }));
};

const releaseWithImage = (version: number, script: string) => {
  const image = nodePath.join(home, `image-${version}`);
  mkdirSync(image, { recursive: true });
  writeFileSync(nodePath.join(image, "Dockerfile"), "FROM scratch");
  writeFileSync(nodePath.join(image, "start-chrome.sh"), script);
  const containers = shippedWith().containers?.map((container) => ({
    ...container,
    images: { chrome: { dockerfile: nodePath.join(image, "Dockerfile") } },
  }));
  return fakeRelease({
    version,
    shipped: shippedWith({}, { containers } as ShippedConfig),
  });
};

const worldWithChrome = async () => {
  const world = createFakeWorld();
  world.docker.start();
  const { failure } = await world.setUp({ folder });
  expect(failure).toBeUndefined();
  expect(engineOf(world)).toBe("computer");
  return world;
};

const worldWithoutChrome = async () => {
  const world = createFakeWorld();
  await world.setUp({ folder });
  world.docker.start();
  return world;
};

describe("Setup with Docker", () => {
  it("adds Chrome after Billy is alive, and changes the engine last", async () => {
    const world = createFakeWorld();
    world.docker.start();

    const { failure, output } = await world.setUp({ folder });

    expect(failure).toBeUndefined();
    expect(output.indexOf("Billy is alive.")).toBeLessThan(
      output.indexOf("Building the image")
    );
    expect(output).toContain("You can chat with him in this time.");
    expect(output).toContain("Billy has his own Chrome.");
    expect(
      deploysOf(world).map(({ config: { vars, containers } }) => [
        vars["BROWSER_ENGINE"],
        containers !== undefined,
      ])
    ).toEqual([
      ["browser-run", false],
      ["browser-run", true],
      ["computer", false],
    ]);
    expect(engineOf(world)).toBe("computer");
    expect(world.workerOf(instance)?.container).toBeDefined();
    expect(chromeResources(world)).toHaveLength(2);
    expect(world.docker.localImages.size).toBe(0);
  });

  it("does nothing more on the next run", async () => {
    const world = await worldWithChrome();
    world.docker.stop();
    const deploys = deploysOf(world).length;

    const { failure, output } = await world.setUp({ folder });

    expect(failure).toBeUndefined();
    expect(output).toContain("Billy is up to date.");
    expect(output).not.toContain("Docker");
    expect(deploysOf(world)).toHaveLength(deploys);
  });
});

it("ends well without Docker, and a later run adds Chrome", async () => {
  const world = createFakeWorld();

  const first = await world.setUp({ folder });
  world.docker.start();
  const second = await world.setUp({ folder });

  expect(first.failure).toBeUndefined();
  expect(first.output).toContain("Billy is alive.");
  expect(first.output).toContain("Docker does not run on this computer");
  expect(first.output).toContain("./billy setup --name billy-one again");
  expect(second.failure).toBeUndefined();
  expect(second.asked).toEqual([]);
  expect(engineOf(world)).toBe("computer");
});

const isChromeDeploy = ({ containers }: InstanceConfig) =>
  containers !== undefined;

const isEngineDeploy = ({ vars }: InstanceConfig) =>
  vars["BROWSER_ENGINE"] === "computer";

describe("A Chrome step that fails", () => {
  const failures: readonly {
    readonly step: string;
    readonly fail: (world: World) => void;
  }[] = [
    {
      step: "the build",
      fail: ({ docker }) => {
        docker.failBuilds("It broke.");
      },
    },
    {
      step: "the push",
      fail: (world) => {
        world.refuseWrangler("containers", "It broke.");
      },
    },
    {
      step: "the deploy of the container",
      fail: (world) => {
        world.refuseWrangler("deploy", "It broke.", isChromeDeploy);
      },
    },
    {
      step: "the change of the engine",
      fail: (world) => {
        world.refuseWrangler("deploy", "It broke.", isEngineDeploy);
      },
    },
  ];

  it.each(failures)(
    "leaves Billy on browser-run after $step, and the next run finishes it",
    async ({ fail }) => {
      const world = createFakeWorld();
      world.docker.start();
      fail(world);

      const { failure, output } = await world.setUp({ folder });

      expect(output).toContain("Billy is alive.");
      expect(failure).toContain("It broke.");
      expect(failure).toContain("Billy himself works.");
      expect(failure).toContain("Run ./billy setup --name billy-one again.");
      expect(engineOf(world)).toBe("browser-run");
      expect(world.docker.localImages.size).toBe(0);

      world.allowWrangler();
      world.docker.failBuilds(undefined);
      const next = await world.setUp({ folder });

      expect(next.failure).toBeUndefined();
      expect(engineOf(world)).toBe("computer");
      expect(chromeResources(world)).toHaveLength(2);
    }
  );

  it("sends the image again when the network fails one time", async () => {
    const world = await worldWithoutChrome();
    let pushes = 0;
    world.refuseWrangler("containers", "The network failed.", () => {
      pushes += 1;
      return pushes === 1;
    });

    const { failure } = await world.setUp({ folder });

    expect(failure).toBeUndefined();
    expect(engineOf(world)).toBe("computer");
    expect(world.docker.localImages.size).toBe(0);
  });

  it("needs no Docker again when the image is at Cloudflare", async () => {
    const world = await worldWithoutChrome();
    world.refuseWrangler("deploy", "It broke.", isChromeDeploy);
    await world.setUp({ folder });
    world.allowWrangler();
    world.docker.stop();

    const { failure } = await world.setUp({ folder });

    expect(failure).toBeUndefined();
    expect(engineOf(world)).toBe("computer");
    expect(
      world.docker.commands.filter((command) => command === "build")
    ).toHaveLength(1);
  });
});

describe("An update of an Instance with Chrome", () => {
  it("keeps the image when the version does not change it", async () => {
    const world = await worldWithChrome();
    const container = world.workerOf(instance)?.container;

    const { failure } = await world.setUp({
      folder,
      release: fakeRelease({ version: 2 }),
    });

    expect(failure).toBeUndefined();
    expect(engineOf(world)).toBe("computer");
    expect(world.workerOf(instance)?.container).toEqual(container);
    expect(chromeResources(world)).toHaveLength(2);
  });

  it("brings a changed image, or keeps the earlier one without Docker", async () => {
    const world = await worldWithChrome();
    const earlier = world.workerOf(instance)?.container;
    const release = releaseWithImage(2, "start");
    world.docker.stop();

    const without = await world.setUp({ folder, release });
    const kept = world.workerOf(instance)?.container;
    world.docker.start();
    const withDocker = await world.setUp({ folder, release });

    expect(without.failure).toBeUndefined();
    expect(without.output).toContain("he keeps the earlier one now");
    expect(kept).toEqual(earlier);
    expect(withDocker.failure).toBeUndefined();
    expect(world.workerOf(instance)?.container).not.toEqual(earlier);
    expect(engineOf(world)).toBe("computer");
  });

  it("records a changed image only after its container is deployed", async () => {
    const world = await worldWithChrome();
    const earlierTag = world.workerOf(instance)?.container?.image.tag;

    await world.setUp({ folder, release: releaseWithImage(2, "start") });

    const recordedTags = deploysOf(world)
      .slice(-2)
      .map(({ config: { vars, containers } }) => [
        containers !== undefined,
        (vars["SETUP_RECORD"] as { readonly chromeImage: string }).chromeImage,
      ]);
    expect(recordedTags).toEqual([
      [true, earlierTag],
      [false, world.workerOf(instance)?.container?.image.tag],
    ]);
  });

  it("keeps browser-run when the Operator went back to it", async () => {
    const world = await worldWithChrome();
    setEngine(world, "browser-run");
    const deploys = deploysOf(world).length;

    const { failure, output } = await world.setUp({ folder });

    expect(failure).toBeUndefined();
    expect(output).not.toContain("Chrome");
    expect(engineOf(world)).toBe("browser-run");
    expect(deploysOf(world)).toHaveLength(deploys);
  });

  it("brings back a container link that a different tool removed", async () => {
    const world = await worldWithChrome();
    removeContainerLink(world);
    world.docker.stop();

    const { failure } = await world.setUp({ folder });

    expect(failure).toBeUndefined();
    expect(world.workerOf(instance)?.container).toBeDefined();
  });
});

it("keeps the settings and the secrets of the Instance", async () => {
  const world = await worldWithoutChrome();
  const secrets = { ...world.billyOf(instance)?.secrets };
  const runtimeSettings = { limits: { cpu_ms: 100_000 } };
  world.changeWorker(instance, (worker) => ({
    ...worker,
    runtimeSettings,
    hasPreviewUrls: false,
    bindings: worker.bindings.map((binding) =>
      binding.name === "BROWSER_EXCLUDED_SITES"
        ? { ...binding, json: ["example.com"] }
        : binding
    ),
  }));

  await world.setUp({ folder });

  expect(engineOf(world)).toBe("computer");
  expect(varOf(world, "BROWSER_EXCLUDED_SITES")).toEqual(["example.com"]);
  expect(world.workerOf(instance)).toMatchObject({
    runtimeSettings,
    hasPreviewUrls: false,
  });
  expect(world.billyOf(instance)?.secrets).toEqual(secrets);
  expect(readdirSync(folder)).toEqual(["operator-token"]);
});

it("is removed completely by a delete", async () => {
  const world = await worldWithChrome();

  const { isDeleted } = await deleteInFakeAccount({
    cloudflare: world.cloudflare,
    instance,
    folder,
  });

  expect(isDeleted).toBe(true);
  expect(world.resources()).toEqual([]);
});
