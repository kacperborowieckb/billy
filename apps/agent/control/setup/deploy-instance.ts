import { writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Effect, Redacted } from "effect";

import { withWorkDirectory } from "../work-directory.ts";
import {
  runWranglerQuietly,
  WranglerFailed,
  withoutSecretsInLogs,
} from "../wrangler.ts";
import type { InstanceConfig } from "./instance-config.ts";
import { withoutSecretValues } from "./instance-secrets.ts";
import type { InstanceSecrets } from "./instance-secrets.ts";
import { SetupFailed } from "./setup-failed.ts";

const writePrivateJson = (folder: string, name: string, content: unknown) =>
  Effect.sync(() => {
    const file = nodePath.join(folder, name);
    writeFileSync(file, JSON.stringify(content), { mode: 0o600 });
    return file;
  });

const plainValuesOf = (secrets: InstanceSecrets) =>
  Object.fromEntries(
    Object.entries(secrets).map(([name, secret]) => [
      name,
      Redacted.value(secret),
    ])
  );

const outputOf = (failure: unknown) =>
  failure instanceof WranglerFailed ? failure.output : String(failure);

const runWranglerStep = (args: readonly string[], advice: string) =>
  runWranglerQuietly(args, withoutSecretsInLogs).pipe(
    Effect.mapError(
      (failure) =>
        new SetupFailed({ message: `${outputOf(failure).trim()}\n\n${advice}` })
    )
  );

const inPrivateFolder = <A, E, R>(
  use: (folder: string) => Effect.Effect<A, E, R>
) => withWorkDirectory("billy-setup-", use);

const runWithConfig = (
  command: readonly string[],
  config: InstanceConfig,
  advice: string
) =>
  inPrivateFolder((folder) =>
    writePrivateJson(folder, "wrangler.json", config).pipe(
      Effect.flatMap((configFile) =>
        runWranglerStep([...command, "--config", configFile], advice)
      )
    )
  );

export const applyDirectoryMigrations = (
  config: InstanceConfig,
  advice: string
) =>
  runWithConfig(
    ["d1", "migrations", "apply", "DIRECTORY", "--remote"],
    config,
    advice
  );

export const deployTriggers = (config: InstanceConfig, advice: string) =>
  runWithConfig(["triggers", "deploy"], config, advice);

export const deployWorker = (
  {
    config,
    secrets,
  }: { readonly config: InstanceConfig; readonly secrets: InstanceSecrets },
  advice: string
) =>
  inPrivateFolder(
    Effect.fnUntraced(function* deployWorkerIn(folder: string) {
      const configFile = yield* writePrivateJson(
        folder,
        "wrangler.json",
        config
      );
      const secretsFile = yield* writePrivateJson(
        folder,
        "secrets.json",
        plainValuesOf(secrets)
      );
      yield* runWranglerStep(
        [
          "deploy",
          "--config",
          configFile,
          "--secrets-file",
          secretsFile,
          "--message",
          "billy setup",
        ],
        advice
      ).pipe(
        Effect.mapError(
          ({ message }) =>
            new SetupFailed({ message: withoutSecretValues(message, secrets) })
        )
      );
    })
  );
