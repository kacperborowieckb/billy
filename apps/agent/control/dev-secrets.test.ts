import { readFileSync, statSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Option } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unstable_readConfig } from "wrangler";

import {
  throwawaySecret,
  throwawaySecretsForDev,
  throwawaySecretsPath,
} from "./dev-secrets.ts";
import { makeTestDirectory } from "./test-directory.ts";
import { wranglerConfigPath } from "./workspace.ts";

const requiredSecrets =
  unstable_readConfig({ config: wranglerConfigPath }).secrets?.required ?? [];

const instance = () => {
  const directory = makeTestDirectory("agent-dev-secrets-");
  const configPath = nodePath.join(directory, "wrangler.jsonc");
  writeFileSync(configPath, readFileSync(wranglerConfigPath, "utf-8"));
  return { directory, configPath };
};

beforeEach(() => {
  for (const name of requiredSecrets) {
    vi.stubEnv(name, undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the throwaway secrets of control dev", () => {
  it("has a value for each required secret and keeps it for the next run", () => {
    const { configPath } = instance();

    const first = throwawaySecretsForDev(configPath);
    const second = throwawaySecretsForDev(configPath);

    expect(Object.keys(first).toSorted()).toEqual(requiredSecrets.toSorted());
    expect(second).toEqual(first);
    expect(throwawaySecret(configPath, "OPERATOR_TOKEN")).toEqual(
      Option.some(first["OPERATOR_TOKEN"])
    );
    expect(statSync(throwawaySecretsPath(configPath)).mode % 0o1000).toBe(
      0o600
    );
  });

  it("leaves a secret that the shell sets", () => {
    const { configPath } = instance();
    vi.stubEnv("OPERATOR_TOKEN", "token-of-the-shell");

    const secrets = throwawaySecretsForDev(configPath);

    expect(Object.keys(secrets)).not.toContain("OPERATOR_TOKEN");
    expect(Object.keys(secrets)).toContain("TELEGRAM_BOT_TOKEN");
  });

  it("makes nothing when the Instance has a .dev.vars file", () => {
    const { directory, configPath } = instance();
    writeFileSync(
      nodePath.join(directory, ".dev.vars"),
      "OPERATOR_TOKEN=token-of-the-file"
    );

    expect(throwawaySecretsForDev(configPath)).toEqual({});
    expect(throwawaySecret(configPath, "OPERATOR_TOKEN")).toEqual(
      Option.none()
    );
  });
});
