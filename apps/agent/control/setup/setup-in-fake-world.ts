import { NodeServices } from "@effect/platform-node";
import { Clock, Console, Effect, Redacted, Terminal } from "effect";
import { FetchHttpClient } from "effect/http";
import { ChildProcessSpawner } from "effect/process";
import { vi } from "vitest";

import type { ModelPath } from "../../src/model-gateway/model-access.ts";
import { openAccount } from "../cloudflare/open-account.ts";
import { instanceContents } from "../fake-cloudflare/account-contents.ts";
import type { FakeAccountShape } from "../fake-cloudflare/account.ts";
import { createFakeCloudflare } from "../fake-cloudflare/fake-cloudflare.ts";
import { instanceNamesOf } from "../instance/instance-names.ts";
import { createFakeBilly } from "./fake-billy.ts";
import type { FakeBilly, FakeBillyBehavior } from "./fake-billy.ts";
import { createFakeTelegram } from "./fake-telegram.ts";
import type { FakeBot } from "./fake-telegram.ts";
import { createFakeWrangler } from "./fake-wrangler.ts";
import type { WranglerAnswer, WranglerRun } from "./fake-wrangler.ts";
import { setupInstance } from "./setup-instance.ts";
import type { AfterMissing, SetupQuestions } from "./setup-questions.ts";
import { createSkippingClock } from "./skipping-clock.ts";

export const accountName = "Home";

export const goodValues = {
  botToken: "123456:marked-bot-token",
  anthropicKey: "sk-ant-marked-key",
  modelToken: "marked-cloudflare-model-token",
} as const;

const subdomain = "fake-operator";

export interface PersonAnswers {
  readonly botTokens?: readonly string[];
  readonly modelPath?: ModelPath;
  readonly modelSecrets?: readonly string[];
  readonly movesBot?: readonly boolean[];
  readonly afterMissing?: readonly (AfterMissing | "stop")[];
}

const inTurn = <A>(name: string, answers: readonly (A | "stop")[]) => {
  const pending = [...answers];
  return Effect.suspend(() => {
    const next = pending.shift();
    if (next === undefined) {
      return Effect.die(`The person has no more answers for: ${name}`);
    }
    return next === "stop"
      ? Effect.fail(new Terminal.QuitError({}))
      : Effect.succeed(next as A);
  });
};

const secretOfPath: Readonly<Record<ModelPath, string>> = {
  anthropic: goodValues.anthropicKey,
  "ai-gateway": goodValues.modelToken,
};

export const createFakeWorld = ({
  account = {},
  bot = {},
  billy: behavior = {},
}: {
  readonly account?: Partial<FakeAccountShape>;
  readonly bot?: Partial<FakeBot>;
  readonly billy?: FakeBillyBehavior;
} = {}) => {
  const cloudflare = createFakeCloudflare(
    [{ name: accountName, subdomain, ...account }],
    { modelToken: goodValues.modelToken }
  );
  const theBot: FakeBot = { username: "my_billy_bot", webhookUrl: "", ...bot };
  const telegram = createFakeTelegram({ [goodValues.botToken]: theBot });
  const billys = new Map<string, FakeBilly>();
  const skipping = createSkippingClock(Date.parse("2026-12-26T10:00:00.000Z"));
  let refusedWrangler:
    | { readonly command: string; readonly output: string }
    | undefined;

  let stopsAfterUpload = false;

  const deploy = ({ config, secrets }: WranglerRun) => {
    const { workers, workflows } = instanceContents({
      name: config.name.replace(/-agent$/u, ""),
      imageTags: [],
    });
    cloudflare.addTo(accountName, {
      workers: workers.map((worker) => ({ ...worker, hasTriggers: false })),
    });
    if (!stopsAfterUpload) {
      cloudflare.addTriggers(accountName, { workflows });
    }
    const host = `${config.name}.${subdomain}.workers.dev`;
    billys.set(
      host,
      createFakeBilly({
        url: `https://${host}`,
        secrets,
        botOf: telegram.botOf,
        behavior,
      })
    );
  };

  const wrangler = createFakeWrangler((run): WranglerAnswer => {
    const [command] = run.args;
    if (refusedWrangler !== undefined && command === refusedWrangler.command) {
      return {
        exitCode: 1,
        output: `${refusedWrangler.output} ${Object.values(run.secrets).join(" ")}`,
      };
    }
    if (command === "deploy") {
      deploy(run);
      return stopsAfterUpload
        ? { exitCode: 1, output: "The Worker was only partially updated." }
        : { exitCode: 0, output: "" };
    }
    if (command === "triggers") {
      const { workflows } = instanceContents({
        name: run.config.name.replace(/-agent$/u, ""),
      });
      cloudflare.addTriggers(accountName, { workflows });
    } else {
      cloudflare.migrateDatabase(
        accountName,
        run.config.d1_databases?.[0]?.database_id ?? ""
      );
    }
    return { exitCode: 0, output: "" };
  });

  const takeNewSecret = async (request: Request) => {
    const worker = new URL(request.url).pathname.match(
      /scripts\/(?<worker>[^/]+)\/secrets$/u
    )?.groups?.["worker"];
    const billy = billys.get(`${worker}.${subdomain}.workers.dev`);
    if (request.method === "PUT" && billy !== undefined) {
      const { name, text } = (await request.clone().json()) as {
        readonly name: string;
        readonly text: string;
      };
      billy.secrets[name] = text;
    }
  };

  const answer = async (request: Request): Promise<Response> => {
    const { hostname } = new URL(request.url);
    if (hostname === "api.telegram.org") {
      return telegram.fetch(request);
    }
    if (hostname === "api.anthropic.com") {
      const isGood =
        request.headers.get("Authorization") ===
        `Bearer ${goodValues.anthropicKey}`;
      return Response.json({}, { status: isGood ? 200 : 401 });
    }
    const billy = billys.get(hostname);
    if (billy !== undefined) {
      return await billy.fetch(request);
    }
    await takeNewSecret(request);
    return await cloudflare.fetch(request);
  };

  const fetch: typeof globalThis.fetch = (input, init) =>
    skipping.whileOpen(() => answer(new Request(input, init)));

  const setUp = async ({
    instance = "billy-one",
    folder,
    person = {},
  }: {
    readonly instance?: string;
    readonly folder: string;
    readonly person?: PersonAnswers;
  }) => {
    const {
      modelPath = "anthropic",
      movesBot = [],
      afterMissing = [],
    } = person;
    const botTokens = person.botTokens ?? [goodValues.botToken];
    const modelSecrets = person.modelSecrets ?? [secretOfPath[modelPath]];
    const lines: string[] = [];
    const asked: string[] = [];
    const noted = <A>(name: string, answers: readonly (A | "stop")[]) =>
      Effect.sync(() => asked.push(name)).pipe(
        Effect.andThen(inTurn(name, answers))
      );
    const moves = noted("bot move", movesBot);
    const missing = noted("missing", afterMissing);
    const modelSecret = noted("model secret", modelSecrets).pipe(
      Effect.map((secret) => Redacted.make(secret))
    );
    const questions: SetupQuestions = {
      askAfterMissing: () => missing,
      askForBotToken: noted("bot token", botTokens).pipe(
        Effect.map((token) => Redacted.make(token))
      ),
      confirmBotMove: () => moves,
      askForModelPath: noted("model path", [modelPath]),
      askForModelSecret: () => modelSecret,
    };
    const keep = (...texts: readonly unknown[]) => {
      lines.push(texts.join(" "));
    };
    const globalFetch = vi.spyOn(globalThis, "fetch").mockImplementation(fetch);
    const failure = await Effect.runPromise(
      Effect.gen(function* setUpEffect() {
        const api = yield* openAccount(
          Effect.succeed(Redacted.make(cloudflare.token)),
          () => Effect.die("one account")
        );
        yield* setupInstance({ api, instance, folder, questions });
      }).pipe(
        Effect.as(undefined),
        Effect.catchTag("QuitError", () =>
          Effect.succeed("The person stopped.")
        ),
        Effect.catch((error) => Effect.succeed(error.message)),
        Effect.provideService(
          ChildProcessSpawner.ChildProcessSpawner,
          wrangler.spawner
        ),
        Effect.provide(NodeServices.layer),
        Effect.provideService(Clock.Clock, skipping.clock),
        Effect.provideService(FetchHttpClient.Fetch, fetch),
        Effect.provideService(Console.Console, {
          ...globalThis.console,
          log: keep,
          error: keep,
        })
      )
    ).finally(() => {
      globalFetch.mockRestore();
    });
    return { failure, asked, output: lines.join("\n") };
  };

  return {
    cloudflare,
    bot: theBot,
    wrangler,
    setUp,
    billyOf: (instance: string) =>
      billys.get(
        `${instanceNamesOf(instance).worker}.${subdomain}.workers.dev`
      ),
    resources: () => cloudflare.resourcesOf(accountName),
    stopDeployAfterUpload: () => {
      stopsAfterUpload = true;
    },
    refuseWrangler: (command: string, output: string) => {
      refusedWrangler = { command, output };
    },
    allowWrangler: () => {
      refusedWrangler = undefined;
    },
  };
};
