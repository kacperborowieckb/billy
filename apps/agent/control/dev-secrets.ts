import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Option, Schema } from "effect";
import { unstable_getVarsForDev, unstable_readConfig } from "wrangler";

import { temporarySecrets } from "./local-worker.ts";

const StoredSecretsSchema = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.String)
);

export const throwawaySecretsPath = (configPath: string) =>
  nodePath.join(
    nodePath.dirname(configPath),
    ".wrangler",
    "state",
    "throwaway-secrets.json"
  );

const storedThrowawaySecrets = (
  configPath: string
): Readonly<Record<string, string>> => {
  const file = throwawaySecretsPath(configPath);
  return existsSync(file)
    ? Schema.decodeUnknownSync(StoredSecretsSchema)(readFileSync(file, "utf-8"))
    : {};
};

export const throwawaySecret = (configPath: string, name: string) =>
  Option.fromNullishOr(storedThrowawaySecrets(configPath)[name]);

export const hasDevVarsFile = (configPath: string) =>
  existsSync(nodePath.join(nodePath.dirname(configPath), ".dev.vars"));

const unsetRequiredSecrets = (configPath: string) => {
  const required: readonly string[] =
    unstable_readConfig({ config: configPath }).secrets?.required ?? [];
  const configured = unstable_getVarsForDev(
    configPath,
    undefined,
    {},
    undefined,
    true,
    { required: [...required] }
  );
  return required.filter((name) => !(name in configured));
};

export const throwawaySecretsForDev = (
  configPath: string
): Readonly<Record<string, string>> => {
  if (hasDevVarsFile(configPath)) {
    return {};
  }
  const unset = new Set(unsetRequiredSecrets(configPath));
  if (unset.size === 0) {
    return {};
  }
  const kept = {
    ...temporarySecrets(),
    ...storedThrowawaySecrets(configPath),
  };
  const file = throwawaySecretsPath(configPath);
  mkdirSync(nodePath.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(kept), { mode: 0o600 });
  return Object.fromEntries(
    Object.entries(kept).filter(([name]) => unset.has(name))
  );
};
