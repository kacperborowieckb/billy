import { existsSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Effect } from "effect";
import { experimental_readRawConfig } from "wrangler";

import { hasDevVarsFile } from "./dev-secrets.ts";
import { realModelAccess } from "./eval/eval-command.ts";
import { scopedWorkDirectory } from "./work-directory.ts";
import { agentRoot, wranglerConfigPath } from "./workspace.ts";

interface DevModel {
  readonly notice: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

const fakeGatewayToken = "local-fake-gateway";

export const fakeDevModel = (aiGatewayUrl: string): DevModel => ({
  notice: `Fake AI Gateway: ${aiGatewayUrl}`,
  args: [
    "--var",
    `AI_GATEWAY_URL:${aiGatewayUrl}`,
    "--var",
    `AI_GATEWAY_TOKEN:${fakeGatewayToken}`,
  ],
  env: {},
});

const configWithRequiredGatewayToken = () => {
  const { rawConfig } = experimental_readRawConfig({
    config: wranglerConfigPath,
  });
  return {
    ...rawConfig,
    secrets: {
      required: [...(rawConfig.secrets?.required ?? []), "AI_GATEWAY_TOKEN"],
    },
  };
};

const secretFiles = () =>
  (hasDevVarsFile(wranglerConfigPath) ? [".dev.vars"] : [".env", ".env.local"])
    .map((name) => nodePath.join(agentRoot, name))
    .filter((file) => existsSync(file));

export const realDevModel = Effect.gen(function* realDevModel() {
  const { aiGatewayUrl, aiGatewayToken } = yield* realModelAccess;
  const folder = yield* scopedWorkDirectory("billy-dev-");
  const configFile = nodePath.join(folder, "wrangler.json");
  yield* Effect.sync(() =>
    writeFileSync(configFile, JSON.stringify(configWithRequiredGatewayToken()))
  );
  return {
    notice: "Real model through AI Gateway: each model call costs money.",
    args: [
      "--config",
      configFile,
      ...secretFiles().flatMap((file) => ["--env-file", file]),
    ],
    env: { AI_GATEWAY_URL: aiGatewayUrl, AI_GATEWAY_TOKEN: aiGatewayToken },
  } satisfies DevModel;
});
