import { randomBytes, randomUUID } from "node:crypto";

import { Effect } from "effect";
import { createTestHarness, experimental_readRawConfig } from "wrangler";

import type { ModelRouteTable } from "../src/model-gateway/model-routes.ts";
import { agentRoot, wranglerConfigPath } from "./workspace.ts";

export interface LocalWorkerSecrets {
  readonly TELEGRAM_BOT_TOKEN: string;
  readonly TELEGRAM_WEBHOOK_SECRET: string;
  readonly AI_GATEWAY_TOKEN: string;
  readonly OPERATOR_TOKEN: string;
  readonly MCP_SEALING_KEYS: string;
  readonly MCP_OAUTH_CLIENTS?: string;
}

export const temporarySecrets = (): LocalWorkerSecrets => ({
  TELEGRAM_BOT_TOKEN: `local-${randomUUID()}`,
  TELEGRAM_WEBHOOK_SECRET: randomUUID(),
  AI_GATEWAY_TOKEN: `local-${randomUUID()}`,
  OPERATOR_TOKEN: randomUUID(),
  MCP_SEALING_KEYS: `local:${randomBytes(32).toString("base64")}`,
});

export interface LocalWorkerOptions {
  readonly main?: string;
  readonly vars: Readonly<Record<string, string | ModelRouteTable>>;
  readonly secrets: LocalWorkerSecrets;
}

const workerInputOf = ({ main, vars, secrets }: LocalWorkerOptions) => {
  const { rawConfig } = experimental_readRawConfig({
    config: wranglerConfigPath,
  });
  return {
    config: { ...rawConfig, ...(main === undefined ? {} : { main }) },
    vars: { ...rawConfig.vars, ...vars },
    secrets: { ...secrets },
  };
};

export const startLocalWorker = (options: LocalWorkerOptions) =>
  Effect.acquireRelease(
    Effect.promise(async () => {
      const harness = createTestHarness({
        root: agentRoot,
        workers: [workerInputOf(options)],
      });
      const { url } = await harness.listen();
      await harness.getWorker().applyD1Migrations("DIRECTORY");
      return { harness, url };
    }),
    ({ harness }) => Effect.promise(() => harness.close())
  ).pipe(Effect.map(({ url }) => url));
