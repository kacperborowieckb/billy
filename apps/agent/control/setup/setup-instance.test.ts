import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { instanceContents } from "../fake-cloudflare/account-contents.ts";
import { operatorTokenFileIn } from "../instance/operator-token.ts";
import {
  accountName,
  createFakeWorld,
  goodValues,
} from "./setup-in-fake-world.ts";

const newInstanceResources = [
  "container-application billy-one-agent-ownercomputer",
  "d1-database billy-one-directory",
  "namespace billy-one-agent_McpHub",
  "namespace billy-one-agent_OwnerComputer",
  "namespace billy-one-agent_PersonalAgent",
  "r2-bucket billy-one-files",
  "worker billy-one-agent",
  "workflow billy-one-background-job",
];

const permissionsOf = (path: string) => statSync(path).mode % 0o1000;

let home = "";
let folder = "";

beforeEach(() => {
  home = mkdtempSync(nodePath.join(tmpdir(), "billy-setup-test-"));
  folder = nodePath.join(home, "account", "billy-one");
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

describe("The setup of a new Instance", () => {
  it("ends when Billy has written, with an Anthropic key", async () => {
    const world = createFakeWorld();

    const { failure, output, asked } = await world.setUp({ folder });

    expect(failure).toBeUndefined();
    expect(asked).toEqual(["bot token", "model path", "model secret"]);
    expect(world.resources()).toEqual(newInstanceResources);
    expect(world.bot.webhookUrl).toBe(
      "https://billy-one-agent.fake-operator.workers.dev/telegram/webhook"
    );
    expect(world.wrangler.runs.at(-1)?.config.vars).toMatchObject({
      MODEL_PATH: "anthropic",
      WEB_SEARCH_PROVIDER: "off",
      BROWSER_ENGINE: "computer",
      EDGE_PUBLIC_URL: "https://billy-one-agent.fake-operator.workers.dev",
    });
    expect(output).toContain("Web Search needs Cloudflare credits");
    expect(output).toContain("Link: https://t.me/bot?start=claim");
    expect(output).toContain("Billy is alive.");
    for (const line of [
      "https://t.me/my_billy_bot",
      "5 USD per month",
      "git pull, and then ./billy setup --name billy-one",
      "./billy delete --name billy-one",
      "/setdomain",
    ]) {
      expect(output).toContain(line);
    }
  });

  it("uses Cloudflare credits, with Web Search", async () => {
    const world = createFakeWorld();

    const { failure, output } = await world.setUp({
      folder,
      person: { modelPath: "ai-gateway" },
    });

    expect(failure).toBeUndefined();
    const deployed = world.wrangler.runs.at(-1);
    expect(deployed?.config.vars).toMatchObject({
      MODEL_PATH: "ai-gateway",
      MODEL_BILLING: "unified-billing",
      AI_GATEWAY_URL: `https://api.cloudflare.com/client/v4/accounts/${world.cloudflare.accountIdOf(accountName)}/ai/v1`,
      AI_GATEWAY_ID: "default",
      WEB_SEARCH_PROVIDER: "exa",
    });
    expect(deployed?.secrets["AI_GATEWAY_TOKEN"]).toBe(goodValues.modelToken);
    expect(output).toContain("Buy credits");
    expect(output).not.toContain("Web Search needs");
  });

  it("deploys with no image and with names of this Instance only", async () => {
    const world = createFakeWorld();
    await world.setUp({ folder });
    await world.setUp({
      instance: "billy-two",
      folder: nodePath.join(home, "account", "billy-two"),
      person: { movesBot: [true] },
    });

    const [first, second] = world.wrangler.runs.filter(
      ({ args }) => args[0] === "deploy"
    );
    expect(first?.configText).not.toMatch(/assistant-|assistant_|Dockerfile/u);
    const limitsOf = (run: typeof first) =>
      run?.config.ratelimits?.map(({ namespace_id: id }) => id) ?? [];
    expect(new Set([...limitsOf(first), ...limitsOf(second)]).size).toBe(4);
    expect(world.resources()).toEqual(
      [
        ...newInstanceResources,
        ...newInstanceResources.map((line) =>
          line.replace("billy-one", "billy-two")
        ),
      ].toSorted()
    );
  });
});

describe("A value that does not work", () => {
  it("asks again for a wrong bot token and makes nothing before", async () => {
    const world = createFakeWorld();

    const { failure, output, asked } = await world.setUp({
      folder,
      person: {
        botTokens: ["hello", "123456:wrong", goodValues.botToken],
      },
    });

    expect(failure).toBeUndefined();
    expect(asked.filter((name) => name === "bot token")).toHaveLength(3);
    expect(output.match(/Telegram does not know this token/gu)).toHaveLength(2);
    expect(output).toContain("https://t.me/BotFather");
  });

  it.each([
    {
      modelPath: "anthropic",
      wrong: "sk-ant-wrong",
      good: goodValues.anthropicKey,
      nextStep: "https://platform.claude.com/settings/keys",
    },
    {
      modelPath: "ai-gateway",
      wrong: "wrong-token",
      good: goodValues.modelToken,
      nextStep: "permission Workers AI Read",
    },
  ] as const)(
    "asks again for a wrong secret of $modelPath",
    async ({ modelPath, wrong, good, nextStep }) => {
      const world = createFakeWorld();

      const { failure, output } = await world.setUp({
        folder,
        person: { modelPath, modelSecrets: ["two words", wrong, good] },
      });

      expect(failure).toBeUndefined();
      expect(output.match(/refused this/gu)).toHaveLength(2);
      expect(output).toContain(nextStep);
    }
  );

  it("has made nothing when the person stops at a wrong value", async () => {
    const world = createFakeWorld();

    const { failure } = await world.setUp({
      folder,
      person: { modelSecrets: ["sk-ant-wrong", "stop"] },
    });

    expect(failure).toBe("The person stopped.");
    expect(world.cloudflare.changes).toEqual([]);
    expect(existsSync(folder)).toBe(false);
  });

  it("asks before it takes a bot from a different address", async () => {
    const world = createFakeWorld({
      bot: { webhookUrl: "https://old.example/hook/secret-part" },
    });

    const { failure, output, asked } = await world.setUp({
      folder,
      person: {
        botTokens: [goodValues.botToken, goodValues.botToken],
        movesBot: [false, true],
      },
    });

    expect(failure).toBeUndefined();
    expect(asked.filter((name) => name === "bot move")).toHaveLength(2);
    expect(output).toContain("Paste the token of a different bot.");
    expect(world.bot.webhookUrl).toContain("billy-one-agent");
  });
});

describe("An account that is not ready", () => {
  it.each([
    { account: { hasWorkersPaid: false }, link: "workers/plans" },
    { account: { hasR2: false }, link: "r2" },
    { account: { subdomain: null }, link: "workers/onboarding" },
  ])("gives the link $link and makes nothing", async ({ account, link }) => {
    const world = createFakeWorld({ account });

    const { failure, output, asked } = await world.setUp({
      folder,
      person: { afterMissing: ["check-again", "stop"] },
    });

    expect(failure).toBe("The person stopped.");
    expect(asked).toEqual(["missing", "missing"]);
    expect(
      output.split(`https://dash.cloudflare.com/?to=/:account/${link}\n`)
    ).toHaveLength(2);
    expect(world.cloudflare.changes).toEqual([]);
    expect(world.wrangler.runs).toEqual([]);
    expect(existsSync(folder)).toBe(false);
  });

  it("goes on when the person says that the account has the plan", async () => {
    const world = createFakeWorld({ account: { hasWorkersPaid: false } });

    const { failure } = await world.setUp({
      folder,
      person: { afterMissing: ["go-on"] },
    });

    expect(failure).toBeUndefined();
  });
});

describe("The secret values", () => {
  it("are in no output, argument, environment, or readable file", async () => {
    const world = createFakeWorld();
    const { output } = await world.setUp({ folder });

    const { runs } = world.wrangler;
    const secrets = Object.values(runs.at(-1)?.secrets ?? {});
    expect(secrets).toHaveLength(6);
    expect(secrets).toContain(goodValues.botToken);
    expect(secrets).toContain(goodValues.anthropicKey);
    for (const secret of secrets) {
      expect(output).not.toContain(secret);
      for (const { args, env, configText } of runs) {
        expect(args.join(" ")).not.toContain(secret);
        expect(JSON.stringify(env)).not.toContain(secret);
        expect(configText).not.toContain(secret);
      }
    }
    for (const run of runs) {
      expect(run.env).toMatchObject({ WRANGLER_WRITE_LOGS: "false" });
      expect(run.modes[0]).toBe(0o700);
      expect(new Set(run.modes.slice(1))).toEqual(new Set([0o600]));
      expect(existsSync(run.folder)).toBe(false);
    }
  });

  it("leaves only the Operator token on the computer, for this person only", async () => {
    const world = createFakeWorld();
    await world.setUp({ folder });

    const file = operatorTokenFileIn(folder);
    expect(readdirSync(folder)).toEqual(["operator-token"]);
    expect(readFileSync(file, "utf-8").trim()).toBe(
      world.billyOf("billy-one")?.secrets["OPERATOR_TOKEN"]
    );
    expect(permissionsOf(file)).toBe(0o600);
    expect(permissionsOf(folder)).toBe(0o700);
  });

  it("are hidden in the output of a deploy that failed", async () => {
    const world = createFakeWorld();
    world.refuseWrangler("deploy", "The bundle is too large.");

    const { failure } = await world.setUp({ folder });

    expect(failure).toContain("The bundle is too large.");
    expect(failure).toContain("Run ./billy setup --name billy-one again.");
    expect(failure).not.toContain("marked");
    expect(world.wrangler.runs.every((run) => !existsSync(run.folder))).toBe(
      true
    );
  });
});

describe("Setup after a stop", () => {
  it.each(["d1", "deploy"])(
    "goes on after a failed wrangler %s",
    async (command) => {
      const world = createFakeWorld();
      world.refuseWrangler(command, "Cloudflare is not available.");
      const stopped = await world.setUp({ folder });
      expect(stopped.failure).toContain("Cloudflare is not available.");
      world.allowWrangler();

      const { failure } = await world.setUp({ folder });

      expect(failure).toBeUndefined();
      expect(world.resources()).toEqual(newInstanceResources);
    }
  );

  it("finishes a deploy that stopped after the upload of the Worker", async () => {
    const world = createFakeWorld();
    world.stopDeployAfterUpload();
    const stopped = await world.setUp({ folder });
    expect(stopped.failure).toContain("only partially updated");
    expect(world.resources()).not.toContain(
      "workflow billy-one-background-job"
    );

    const { failure, output, asked } = await world.setUp({ folder });

    expect(failure).toBeUndefined();
    expect(asked).toEqual([]);
    expect(output).toContain("Finishing it");
    expect(world.resources()).toEqual(newInstanceResources);
    const again = await world.setUp({ folder });
    expect(again.output).not.toContain("Finishing it");
  });

  it("says the next step when Cloudflare refuses a new resource", async () => {
    const world = createFakeWorld();
    world.cloudflare.refuse("d1-database");

    const stopped = await world.setUp({ folder });

    expect(stopped.failure).toContain("Cloudflare refused it");
    expect(stopped.failure).toContain("./billy setup --name billy-one again");
    world.cloudflare.allow("d1-database");
    const { failure } = await world.setUp({ folder });
    expect(failure).toBeUndefined();
    expect(world.resources()).toEqual(newInstanceResources);
  });

  it("does not say that Billy is alive for an Owner who came without a claim", async () => {
    const world = createFakeWorld({ billy: { hasOwner: true } });

    const { failure, output } = await world.setUp({ folder });

    expect(failure).toBeUndefined();
    expect(output).toContain("Setup did not wait for a message");
    expect(output).not.toContain("Billy is alive");
  });

  it("shows a new link when nobody tapped, and asks for no value again", async () => {
    const world = createFakeWorld({ billy: { isTapped: false } });
    const stopped = await world.setUp({ folder });
    expect(stopped.failure).toContain("did not come within 600 seconds");
    expect(stopped.failure).toContain("shows a new link");
    expect(stopped.output).not.toContain("Billy is alive");

    const again = await world.setUp({ folder });

    expect(again.asked).toEqual([]);
    expect(again.output).toContain("is deployed already");
    expect(again.output).toContain("Link: https://t.me/bot?start=claim");
    expect(
      world.wrangler.runs.filter(({ args }) => args[0] === "deploy")
    ).toHaveLength(1);
  });

  it.each(["failed", "waiting"] as const)(
    "does not say that Billy is alive when his first message is %s",
    async (firstMessage) => {
      const world = createFakeWorld({ billy: { firstMessage } });

      const { failure, output } = await world.setUp({ folder });

      expect(failure).toContain('Write "hi" to Billy in Telegram');
      expect(output).not.toContain("Billy is alive");
    }
  );

  it("replaces an Operator token that is lost or refused", async () => {
    const world = createFakeWorld();
    await world.setUp({ folder });
    const billy = world.billyOf("billy-one");
    const first = billy?.secrets["OPERATOR_TOKEN"];
    rmSync(folder, { recursive: true });

    const afterLoss = await world.setUp({ folder });
    const second = billy?.secrets["OPERATOR_TOKEN"];
    if (billy !== undefined) {
      billy.secrets["OPERATOR_TOKEN"] = "a different one";
    }
    const afterRefusal = await world.setUp({ folder });

    expect(afterLoss.failure).toBeUndefined();
    expect(afterRefusal.failure).toBeUndefined();
    expect(second).not.toBe(first);
    expect(readFileSync(operatorTokenFileIn(folder), "utf-8").trim()).toBe(
      billy?.secrets["OPERATOR_TOKEN"]
    );
  });

  it("stops for an Instance whose Worker is gone but whose Owner is not", async () => {
    const { databases, buckets } = instanceContents({ name: "billy-one" });
    const world = createFakeWorld({
      account: {
        contents: [
          {
            buckets,
            databases: databases.map((database) => ({
              ...database,
              owners: 1,
            })),
          },
        ],
      },
    });

    const { failure, asked } = await world.setUp({ folder });

    expect(failure).toContain("Run ./billy delete --name billy-one first");
    expect(asked).toEqual([]);
    expect(world.cloudflare.changes).toEqual([]);
  });

  it("does not touch a Worker that is not Billy", async () => {
    const world = createFakeWorld({
      account: {
        contents: [
          {
            workers: [
              { name: "billy-one-agent", bindings: [], durableClasses: [] },
            ],
          },
        ],
      },
    });

    const { failure, asked } = await world.setUp({ folder });

    expect(failure).toContain("is not a Billy Instance");
    expect(asked).toEqual([]);
    expect(world.cloudflare.changes).toEqual([]);
  });
});
