import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { instanceContents } from "../fake-cloudflare/account-contents.ts";
import type { FakeWorker } from "../fake-cloudflare/account-contents.ts";
import { fakeUuid } from "../fake-cloudflare/fake-ids.ts";
import { operatorTokenFileIn } from "../instance/operator-token.ts";
import { commitOf, fakeRelease, shippedWith } from "./fake-release.ts";
import type { Values } from "./instance-settings.ts";
import type { ShippedConfig } from "./release.ts";
import { createFakeWorld, goodValues } from "./setup-in-fake-world.ts";

type World = ReturnType<typeof createFakeWorld>;

const instance = "billy-one";

const shippedRoutes = shippedWith().vars?.["MODEL_ROUTES"] as {
  readonly primary: { readonly model: string };
  readonly secondary: Values;
  readonly tasks: Values;
};

const sonnetRoute = {
  ...shippedRoutes.primary,
  model: "anthropic/claude-sonnet-5.5",
};

const opusRoute = {
  ...shippedRoutes.primary,
  model: "anthropic/claude-opus-5.5",
};

const updateOf = (shipped: ShippedConfig = shippedWith()) =>
  fakeRelease({ version: 2, shipped });

const varsOf = (worker: FakeWorker | undefined): Values =>
  Object.fromEntries(
    (worker?.bindings ?? [])
      .filter(({ type }) => type === "plain_text" || type === "json")
      .map(({ name, text, json }) => [name, text ?? json])
  );

const setVars = (world: World, vars: Values) => {
  world.changeWorker(instance, (worker) => ({
    ...worker,
    bindings: [
      ...worker.bindings.filter(({ name }) => !(name in vars)),
      ...Object.entries(vars).map(([name, value]) =>
        typeof value === "string"
          ? { name, type: "plain_text", text: value }
          : { name, type: "json", json: value }
      ),
    ],
  }));
};

const removeVar = (world: World, removed: string) => {
  world.changeWorker(instance, (worker) => ({
    ...worker,
    bindings: worker.bindings.filter(({ name }) => name !== removed),
  }));
};

const runningVars = (world: World) => varsOf(world.workerOf(instance));

const commandsRun = (world: World) =>
  world.wrangler.runs.map(({ args }) => args[0]);

let folder = "";

const deployedWorld = async (
  options: Parameters<typeof createFakeWorld>[0] = {},
  person: Parameters<World["setUp"]>[0]["person"] = {}
) => {
  const world = createFakeWorld(options);
  const { failure } = await world.setUp({ folder, person });
  expect(failure).toBeUndefined();
  return world;
};

beforeEach(() => {
  folder = mkdtempSync(nodePath.join(tmpdir(), "billy-update-test-"));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe("An update", () => {
  it("applies the migrations, then deploys the new commit, and asks nothing", async () => {
    const world = await deployedWorld();
    const secrets = { ...world.billyOf(instance)?.secrets };
    const resources = world.resources();

    const { failure, asked, output } = await world.setUp({
      folder,
      release: updateOf(),
    });

    expect(failure).toBeUndefined();
    expect(asked).toEqual([]);
    expect(commandsRun(world)).toEqual(["d1", "deploy", "d1", "deploy"]);
    expect(runningVars(world)["DEPLOYED_COMMIT"]).toBe(commitOf(2));
    expect(world.billyOf(instance)?.secrets).toEqual(secrets);
    expect(world.billyOf(instance)?.claimState()).toBe("claimed");
    expect(world.resources()).toEqual(resources);
    expect(output).toContain("Billy is updated.");
    expect(output).not.toContain("Your own settings stay");
  });

  it("changes nothing and says so when the version is the same", async () => {
    const world = await deployedWorld();
    const changes = [...world.cloudflare.changes];

    const { failure, asked, output } = await world.setUp({ folder });

    expect(failure).toBeUndefined();
    expect(asked).toEqual([]);
    expect(output).toContain("Billy is up to date.");
    expect(commandsRun(world)).toEqual(["d1", "deploy"]);
    expect(world.cloudflare.changes).toEqual(changes);
  });

  it("deploys changes of the clone that are in no commit", async () => {
    const world = await deployedWorld();
    const edited = fakeRelease({
      shipped: shippedWith({ BROWSER_EXCLUDED_SITES: ["example.com"] }),
      committed: shippedWith(),
      isClean: false,
    });

    const { failure, output } = await world.setUp({ folder, release: edited });
    const fromOtherClone = await world.setUp({ folder, release: updateOf() });

    expect(failure).toBeUndefined();
    expect(output).toContain("changes that are in no commit");
    expect(fromOtherClone.output).toContain(
      "Your own settings stay: BROWSER_EXCLUDED_SITES."
    );
    expect(runningVars(world)["BROWSER_EXCLUDED_SITES"]).toEqual([
      "example.com",
    ]);
  });

  it("changes nothing when the clone is older than the version that runs", async () => {
    const world = createFakeWorld();
    await world.setUp({ folder, release: updateOf() });

    const { failure } = await world.setUp({ folder });

    expect(failure).toContain("is newer than this clone");
    expect(failure).toContain("Run git pull");
    expect(commandsRun(world)).toEqual(["d1", "deploy"]);
  });

  it.each([
    { accepts: false, commands: ["d1", "deploy"] },
    { accepts: true, commands: ["d1", "deploy", "d1", "deploy"] },
  ])(
    "asks when the clone does not contain the version that runs: $accepts",
    async ({ accepts, commands }) => {
      const world = await deployedWorld();
      setVars(world, {
        SETUP_RECORD: { commit: "f".repeat(40), settings: {} },
      });

      const { asked, failure } = await world.setUp({
        folder,
        release: updateOf(),
        person: { acceptsUnknownVersion: [accepts] },
      });

      expect(asked).toEqual(["unknown version"]);
      expect(failure === undefined).toBe(accepts);
      expect(commandsRun(world)).toEqual(commands);
    }
  );
});

describe("The settings of the Operator", () => {
  const operatorVars = {
    BROWSER_ENGINE: "computer",
    BROWSER_EXCLUDED_SITES: ["example.com"],
    EDGE_PUBLIC_URL: "https://billy.example.com",
    WEB_SEARCH_PROVIDER: "linkup",
    AI_GATEWAY_ID: "my-gateway",
    MODEL_BILLING: "byok",
    MCP_TEST_SERVER_URL: "https://mcp.example.com",
    OPERATOR_NOTE: "a variable that Billy does not know",
    MODEL_ROUTES: {
      ...shippedRoutes,
      primary: sonnetRoute,
      tasks: { ...shippedRoutes.tasks, reminder_check: "primary" },
    },
  };

  it("stay in two updates, with the secrets and the settings of the Worker", async () => {
    const world = await deployedWorld({}, { modelPath: "ai-gateway" });
    const runtimeSettings = {
      observability: { enabled: true, head_sampling_rate: 1 },
      logpush: true,
      limits: { cpu_ms: 100_000 },
      placement: { mode: "smart", hint: "weur" },
      tail_consumers: [{ service: "my-tail" }],
      streaming_tail_consumers: [{ service: "my-stream" }],
      cache_options: { enabled: true },
    };
    setVars(world, operatorVars);
    world.changeWorker(instance, (worker) => ({
      ...worker,
      runtimeSettings,
      hasPreviewUrls: false,
      bindings: [
        ...worker.bindings,
        { name: "MCP_OAUTH_CLIENTS", type: "secret_text" },
      ],
    }));

    const first = await world.setUp({ folder, release: updateOf() });
    const second = await world.setUp({
      folder,
      release: fakeRelease({ version: 3 }),
    });

    for (const { failure, output } of [first, second]) {
      expect(failure).toBeUndefined();
      expect(output).toContain("MODEL_ROUTES.primary");
      expect(output).toContain("MODEL_ROUTES.tasks.reminder_check");
      expect(output).not.toContain("MODEL_ROUTES.secondary");
      expect(output).not.toContain("The new version also changed");
    }
    expect(runningVars(world)).toMatchObject({
      ...operatorVars,
      DEPLOYED_COMMIT: commitOf(3),
    });
    expect(world.workerOf(instance)?.runtimeSettings).toEqual(runtimeSettings);
    expect(world.workerOf(instance)?.hasPreviewUrls).toBe(false);
    expect(world.workerOf(instance)?.bindings).toContainEqual({
      name: "MCP_OAUTH_CLIENTS",
      type: "secret_text",
    });
  });

  it.each([
    { region: "aws:eu-central-1" },
    { host: "db.example.com:5432" },
    { hostname: "db.example.com" },
  ])("keep the placement near %o, in both forms of the API", async (target) => {
    const world = await deployedWorld();
    const mode = "targeted";
    const updateFrom = (placement: Values, version: number) => {
      world.changeWorker(instance, (worker) => ({
        ...worker,
        runtimeSettings: { placement },
      }));
      return world.setUp({ folder, release: fakeRelease({ version }) });
    };

    const flat = await updateFrom({ mode, ...target }, 2);
    const afterFlat = world.workerOf(instance)?.runtimeSettings;
    const listed = await updateFrom({ mode, target: [target] }, 3);
    const afterListed = world.workerOf(instance)?.runtimeSettings;

    expect([flat.failure, listed.failure]).toEqual([undefined, undefined]);
    for (const settings of [afterFlat, afterListed]) {
      expect(settings).toMatchObject({ placement: { mode, ...target } });
    }
  });

  it("are named when an edit in the clone replaces them", async () => {
    const world = await deployedWorld();
    setVars(world, { BROWSER_EXCLUDED_SITES: ["mine.com"] });
    const edited = fakeRelease({
      shipped: shippedWith({ BROWSER_EXCLUDED_SITES: ["edit.com"] }),
      committed: shippedWith(),
      isClean: false,
    });

    const { output } = await world.setUp({ folder, release: edited });

    expect(output).toContain(
      "replaces the value of the Instance: BROWSER_EXCLUDED_SITES."
    );
    expect(runningVars(world)["BROWSER_EXCLUDED_SITES"]).toEqual(["edit.com"]);
  });

  it("win over a new shipped value, and the other shipped values change", async () => {
    const world = await deployedWorld();
    setVars(world, {
      MODEL_ROUTES: { ...shippedRoutes, primary: sonnetRoute },
    });
    const { tasks } = shippedRoutes;
    const nextVersion = updateOf(
      shippedWith({
        ANTHROPIC_API_URL: "https://api.anthropic.com/v2",
        NEW_IN_VERSION_2: "on",
        MODEL_ROUTES: {
          ...shippedRoutes,
          primary: opusRoute,
          secondary: opusRoute,
          tasks: { ...tasks, new_task: "secondary" },
        },
      })
    );

    const { failure, output } = await world.setUp({
      folder,
      release: nextVersion,
    });

    expect(failure).toBeUndefined();
    expect(output).toContain(
      "The new version also changed MODEL_ROUTES.primary, and your value stays."
    );
    expect(runningVars(world)).toMatchObject({
      ANTHROPIC_API_URL: "https://api.anthropic.com/v2",
      NEW_IN_VERSION_2: "on",
      MODEL_ROUTES: {
        primary: sonnetRoute,
        secondary: opusRoute,
        tasks: { ...tasks, new_task: "secondary" },
      },
    });
  });

  it("get the shipped value again when the Operator deletes the variable", async () => {
    const world = await deployedWorld();
    setVars(world, { BROWSER_EXCLUDED_SITES: [] });
    await world.setUp({ folder, release: updateOf() });
    removeVar(world, "BROWSER_EXCLUDED_SITES");

    const { output } = await world.setUp({ folder, release: updateOf() });

    expect(output).toContain("Billy is updated.");
    expect(runningVars(world)["BROWSER_EXCLUDED_SITES"]).toEqual(
      shippedWith().vars?.["BROWSER_EXCLUDED_SITES"]
    );
  });

  it("stay when the Instance has no record of the shipped values", async () => {
    const world = await deployedWorld();
    removeVar(world, "SETUP_RECORD");
    setVars(world, { BROWSER_EXCLUDED_SITES: ["example.com"] });

    const { failure } = await world.setUp({ folder, release: updateOf() });

    expect(failure).toBeUndefined();
    expect(runningVars(world)["BROWSER_EXCLUDED_SITES"]).toEqual([
      "example.com",
    ]);
  });

  it("stop the update when the new version cannot use one of them", async () => {
    const world = await deployedWorld();
    setVars(world, { MODEL_ROUTES: "broken" });

    const { failure } = await world.setUp({ folder, release: updateOf() });

    expect(failure).toContain("cannot use the value of MODEL_ROUTES");
    expect(failure).toContain("setup changed nothing");
    expect(commandsRun(world)).toEqual(["d1", "deploy"]);
  });

  it("do not lose the container, the database, or the bucket of the Instance", async () => {
    const world = await deployedWorld();
    const container = {
      applicationName: "billy-one-agent-ownercomputer",
      image: {
        repository: "billy-one-agent-ownercomputer-chrome",
        tag: "wrangler-first",
      },
    };
    world.changeWorker(instance, (worker) => ({
      ...worker,
      container,
      bindings: worker.bindings.map((binding) =>
        binding.type === "r2_bucket"
          ? { ...binding, bucket_name: "older-files" }
          : binding
      ),
    }));
    const databaseId = world
      .workerOf(instance)
      ?.bindings.find(({ name }) => name === "DIRECTORY")?.["database_id"];

    await world.setUp({ folder, release: updateOf() });

    expect(world.workerOf(instance)?.container).toEqual(container);
    const { config } = world.wrangler.runs.at(-1) ?? {};
    expect(config?.d1_databases?.[0]?.database_id).toBe(databaseId);
    expect(config?.r2_buckets?.[0]?.bucket_name).toBe("older-files");
  });
});

describe("An update that fails", () => {
  it.each(["d1", "deploy"])(
    "leaves the earlier version when wrangler %s fails",
    async (command) => {
      const world = await deployedWorld();
      world.refuseWrangler(command, "Cloudflare is not available.");

      const { failure } = await world.setUp({ folder, release: updateOf() });

      expect(failure).toContain("Cloudflare is not available.");
      expect(failure).toContain("The earlier version of Billy still runs");
      expect(runningVars(world)["DEPLOYED_COMMIT"]).toBe(commitOf(1));
      world.allowWrangler();
      const again = await world.setUp({ folder, release: updateOf() });
      expect(again.failure).toBeUndefined();
      expect(runningVars(world)["DEPLOYED_COMMIT"]).toBe(commitOf(2));
    }
  );

  it("finishes on the next run when it stopped after the upload", async () => {
    const world = await deployedWorld();
    const release = updateOf(
      shippedWith({}, { triggers: { crons: ["42 * * * *"] } })
    );
    world.stopDeployAfterUpload();

    const stopped = await world.setUp({ folder, release });
    const next = await world.setUp({ folder, release });
    const last = await world.setUp({ folder, release });

    expect(stopped.failure).toContain("but the deploy did not finish");
    expect(next.failure).toBeUndefined();
    expect(next.output).toContain("Finishing it");
    expect(world.workerOf(instance)?.crons).toEqual(["42 * * * *"]);
    expect(last.output).not.toContain("Finishing it");
  });

  it("gives the way back when the new version does not answer", async () => {
    const world = await deployedWorld({
      billy: { requestsBeforeNewVersion: 1000 },
    });

    const { failure } = await world.setUp({ folder, release: updateOf() });

    expect(failure).toContain(
      `wrangler rollback ${fakeUuid("billy-one-agent version 1")} --name billy-one-agent`
    );
  });
});

it("deploys again when the newest version was uploaded and never started", async () => {
  const world = await deployedWorld();
  await world.setUp({ folder, release: updateOf() });
  world.changeWorker(instance, (worker) => ({
    ...worker,
    undeployedVersions: 1,
  }));

  const next = await world.setUp({ folder, release: updateOf() });
  const last = await world.setUp({ folder, release: updateOf() });

  expect(next.failure).toBeUndefined();
  expect(next.output).toContain("Billy is updated.");
  expect(last.output).toContain("Billy is up to date.");
});

describe("A new version that answers with errors", () => {
  it("gives the way back, also on the next run", async () => {
    const world = await deployedWorld({ billy: { isNewVersionBroken: true } });

    const first = await world.setUp({ folder, release: updateOf() });
    const second = await world.setUp({ folder, release: updateOf() });

    expect(first.failure).toContain(
      `wrangler rollback ${fakeUuid("billy-one-agent version 1")} --name billy-one-agent`
    );
    expect(second.failure).toContain(
      "wrangler deployments list --name billy-one-agent"
    );
    expect(second.failure).toContain("wrangler rollback <version id>");
  });
});

describe("An update from a different computer", () => {
  it("replaces the Operator token and keeps all other secrets", async () => {
    const world = await deployedWorld();
    const before = { ...world.billyOf(instance)?.secrets };
    rmSync(folder, { recursive: true });

    const { failure, asked } = await world.setUp({
      folder,
      release: updateOf(),
    });

    expect(failure).toBeUndefined();
    expect(asked).toEqual([]);
    const after = world.billyOf(instance)?.secrets ?? {};
    expect(after).toEqual({
      ...before,
      OPERATOR_TOKEN: after["OPERATOR_TOKEN"],
    });
    expect(after["OPERATOR_TOKEN"]).not.toBe(before["OPERATOR_TOKEN"]);
    expect(readFileSync(operatorTokenFileIn(folder), "utf-8").trim()).toBe(
      after["OPERATOR_TOKEN"]
    );
  });

  it("makes a secret that a new version needs", async () => {
    const world = await deployedWorld();
    world.changeWorker(instance, (worker) => ({
      ...worker,
      bindings: worker.bindings.filter(
        ({ name }) => name !== "OWNER_PROOF_TOKEN_KEY"
      ),
    }));

    await world.setUp({ folder, release: updateOf() });

    expect(Object.keys(world.wrangler.runs.at(-1)?.secrets ?? {})).toEqual([
      "OWNER_PROOF_TOKEN_KEY",
    ]);
  });
});

describe("A change of the model choice", () => {
  it("goes to Cloudflare credits and back, and turns Web Search on and off", async () => {
    const world = await deployedWorld();
    setVars(world, { BROWSER_EXCLUDED_SITES: ["example.com"] });

    const toCredits = await world.setUp({
      folder,
      changesModel: true,
      person: {
        modelPath: "ai-gateway",
        modelSecrets: ["wrong", goodValues.modelToken],
      },
    });
    const onCredits = runningVars(world);
    const toKey = await world.setUp({ folder, changesModel: true });

    expect(toCredits.failure).toBeUndefined();
    expect(toCredits.asked).toEqual([
      "model path",
      "model secret",
      "model secret",
    ]);
    expect(onCredits).toMatchObject({
      MODEL_PATH: "ai-gateway",
      MODEL_BILLING: "unified-billing",
      AI_GATEWAY_ID: "default",
      WEB_SEARCH_PROVIDER: "exa",
      BROWSER_EXCLUDED_SITES: ["example.com"],
    });
    expect(toKey.failure).toBeUndefined();
    expect(runningVars(world)).toMatchObject({
      MODEL_PATH: "anthropic",
      WEB_SEARCH_PROVIDER: "off",
    });
    expect(toCredits.output).not.toContain(goodValues.modelToken);
    expect(world.billyOf(instance)?.secrets).toMatchObject({
      AI_GATEWAY_TOKEN: goodValues.modelToken,
      ANTHROPIC_API_KEY: goodValues.anthropicKey,
      TELEGRAM_BOT_TOKEN: goodValues.botToken,
    });
  });

  it("replaces only the token when the choice is the same", async () => {
    const world = await deployedWorld({}, { modelPath: "ai-gateway" });
    setVars(world, { AI_GATEWAY_ID: "my-gateway" });
    const before = runningVars(world);

    await world.setUp({
      folder,
      changesModel: true,
      person: { modelPath: "ai-gateway" },
    });

    expect(runningVars(world)).toEqual(before);
    expect(Object.keys(world.wrangler.runs.at(-1)?.secrets ?? {})).toEqual([
      "AI_GATEWAY_TOKEN",
    ]);
  });

  it("changes nothing when the person stops, or when a route has no Claude model", async () => {
    const world = await deployedWorld({}, { modelPath: "ai-gateway" });
    const stopped = await world.setUp({
      folder,
      changesModel: true,
      person: { modelSecrets: ["stop"] },
    });
    setVars(world, {
      MODEL_ROUTES: {
        ...shippedRoutes,
        primary: { ...shippedRoutes.primary, model: "@cf/some/model" },
      },
    });
    const refused = await world.setUp({ folder, changesModel: true });

    expect(stopped.failure).toBe("The person stopped.");
    expect(refused.failure).toContain("cannot use the value of MODEL_ROUTES");
    expect(commandsRun(world)).toEqual(["d1", "deploy"]);
  });
});

describe("A setup that stopped", () => {
  it.each([0, 1])(
    "goes on after a stop with %i changes made, with no duplicate",
    async (changes) => {
      const world = createFakeWorld();
      world.cloudflare.stopAfterChanges(changes);
      const stopped = await world.setUp({ folder });
      world.cloudflare.continueAgain();

      const { failure } = await world.setUp({ folder });

      expect(stopped.failure).toBeDefined();
      expect(failure).toBeUndefined();
      const resources = world.resources();
      expect(new Set(resources).size).toBe(resources.length);
      expect(world.cloudflare.changes).toEqual([
        "r2-bucket billy-one-files",
        "d1-database billy-one-directory",
      ]);
    }
  );

  it("stops for an old container application whose Worker is gone", async () => {
    const { containerApplications } = instanceContents({ name: instance });
    const world = createFakeWorld({
      account: { contents: [{ containerApplications }] },
    });

    const { failure, asked } = await world.setUp({ folder });

    expect(failure).toContain("Run ./billy delete --name billy-one first");
    expect(asked).toEqual([]);
    expect(world.cloudflare.changes).toEqual([]);
  });
});

it("refuses the name of an Instance from before setup and sends nothing that changes it", async () => {
  const world = createFakeWorld({
    account: { contents: [instanceContents({ name: "assistant" })] },
  });
  const before = world.resources();

  const { failure, asked } = await world.setUp({
    instance: "assistant",
    folder,
  });

  expect(failure).toContain("Only ./billy delete --name assistant works");
  expect(asked).toEqual([]);
  expect(world.wrangler.runs).toEqual([]);
  expect(world.cloudflare.changes).toEqual([]);
  expect(world.resources()).toEqual(before);
});
