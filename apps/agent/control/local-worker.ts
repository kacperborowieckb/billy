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
  readonly OWNER_PROOF_TOKEN_KEY: string;
  readonly MCP_OAUTH_CLIENTS?: string;
}

export const temporarySecrets = (): LocalWorkerSecrets => ({
  TELEGRAM_BOT_TOKEN: `local-${randomUUID()}`,
  TELEGRAM_WEBHOOK_SECRET: randomUUID(),
  AI_GATEWAY_TOKEN: `local-${randomUUID()}`,
  OPERATOR_TOKEN: randomUUID(),
  MCP_SEALING_KEYS: `local:${randomBytes(32).toString("base64")}`,
  OWNER_PROOF_TOKEN_KEY: randomBytes(32).toString("base64"),
});

export interface LocalWorkerOptions {
  readonly main?: string;
  readonly operatorMetricSinkUrl?: string;
  readonly transcriptionUrl?: string;
  readonly remoteBrowser?: boolean;
  readonly vars: Readonly<Record<string, string | ModelRouteTable>>;
  readonly secrets: LocalWorkerSecrets;
}

interface LocalDirectoryStatement {
  readonly bind: (...values: readonly string[]) => LocalDirectoryStatement;
  readonly all: () => Promise<{ readonly results: readonly unknown[] }>;
  readonly run: () => Promise<unknown>;
}

export interface LocalBindings {
  readonly DIRECTORY: {
    readonly prepare: (sql: string) => LocalDirectoryStatement;
  };
  readonly FILES: {
    readonly list: (options: { readonly prefix: string }) => Promise<{
      readonly objects: readonly { readonly key: string }[];
    }>;
  };
}

const fakeAiWorkerName = "fake-ai";
const fakeMetricsWorkerName = "fake-metrics";

const remoteBrowserConfigOf = (
  remoteBrowser: boolean,
  browser: { readonly binding: string } | undefined
) =>
  remoteBrowser && browser !== undefined
    ? { browser: { ...browser, remote: true } }
    : {};

const workerInputsOf = ({
  main,
  operatorMetricSinkUrl,
  transcriptionUrl,
  remoteBrowser = false,
  vars,
  secrets,
}: LocalWorkerOptions) => {
  const { rawConfig } = experimental_readRawConfig({
    config: wranglerConfigPath,
  });
  const { ai, analytics_engine_datasets: datasets, ...localConfig } = rawConfig;
  const fakeMetricsServices =
    operatorMetricSinkUrl === undefined
      ? []
      : (datasets ?? []).map(({ binding }: { readonly binding: string }) => ({
          binding,
          service: fakeMetricsWorkerName,
          entrypoint: "FakeOperatorMetrics",
        }));
  const fakeMetricsWorkers =
    operatorMetricSinkUrl === undefined
      ? []
      : [
          {
            config: {
              name: fakeMetricsWorkerName,
              main: "control/fake-metrics-worker.ts",
              ...(rawConfig.compatibility_date === undefined
                ? {}
                : { compatibility_date: rawConfig.compatibility_date }),
            },
            vars: { METRICS_SINK_URL: operatorMetricSinkUrl },
          },
        ];
  const fakeAiServices =
    ai?.binding === undefined
      ? []
      : [
          {
            binding: ai.binding,
            service: fakeAiWorkerName,
            entrypoint: "FakeAi",
          },
        ];
  return [
    {
      config: {
        ...localConfig,
        ...remoteBrowserConfigOf(remoteBrowser, localConfig.browser),
        services: [...fakeAiServices, ...fakeMetricsServices],
        ...(main === undefined ? {} : { main }),
      },
      vars: { ...rawConfig.vars, ...vars },
      secrets: { ...secrets },
    },
    {
      config: {
        name: fakeAiWorkerName,
        main: "control/fake-ai-worker.ts",
        ...(rawConfig.compatibility_date === undefined
          ? {}
          : { compatibility_date: rawConfig.compatibility_date }),
      },
      ...(transcriptionUrl === undefined
        ? {}
        : { vars: { TRANSCRIPTION_URL: transcriptionUrl } }),
    },
    ...fakeMetricsWorkers,
  ];
};

export const startInspectableWorker = (options: LocalWorkerOptions) =>
  Effect.acquireRelease(
    Effect.promise(async () => {
      const harness = createTestHarness({
        root: agentRoot,
        workers: workerInputsOf(options),
      });
      const { url } = await harness.listen();
      const worker = harness.getWorker();
      await worker.applyD1Migrations("DIRECTORY");
      return { harness, worker, url };
    }),
    ({ harness }) => Effect.promise(() => harness.close())
  );

type StartedWorker = Effect.Success<ReturnType<typeof startInspectableWorker>>;

export type InspectableWorker = StartedWorker["worker"];

export type InspectableHarness = StartedWorker["harness"];

export const localBindingsOf = async (worker: InspectableWorker) =>
  (await worker.getEnv()) as unknown as LocalBindings;

export const startLocalWorker = (options: LocalWorkerOptions) =>
  startInspectableWorker(options).pipe(Effect.map(({ url }) => url));
