import { writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Effect, Redacted, Schedule } from "effect";

import { endOf } from "../quiet-command.ts";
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

const runWranglerStep = (args: readonly string[]) =>
  runWranglerQuietly(args, withoutSecretsInLogs).pipe(
    Effect.mapError(
      (failure) => new SetupFailed({ message: outputOf(failure).trim() })
    )
  );

export const adviseOnFailure =
  <E, R>(advice: Effect.Effect<string, E, R>) =>
  <A, R2>(step: Effect.Effect<A, SetupFailed, R2>) =>
    step.pipe(
      Effect.catchTag("SetupFailed", ({ message }) =>
        advice.pipe(
          Effect.flatMap((text) =>
            Effect.fail(new SetupFailed({ message: `${message}\n\n${text}` }))
          )
        )
      )
    );

const inPrivateFolder = <A, E, R>(
  use: (folder: string) => Effect.Effect<A, E, R>
) => withWorkDirectory("billy-setup-", use);

const runWithConfig = (command: readonly string[], config: InstanceConfig) =>
  inPrivateFolder((folder) =>
    writePrivateJson(folder, "wrangler.json", config).pipe(
      Effect.flatMap((configFile) =>
        runWranglerStep([...command, "--config", configFile])
      )
    )
  );

export const applyDirectoryMigrations = (config: InstanceConfig) =>
  runWithConfig(["d1", "migrations", "apply", "DIRECTORY", "--remote"], config);

export const deployTriggers = (config: InstanceConfig) =>
  runWithConfig(["triggers", "deploy"], config);

export const pushImage = (config: InstanceConfig, image: string) =>
  runWithConfig(["containers", "push", image], config).pipe(
    Effect.retry({ times: 2, schedule: Schedule.spaced("5 seconds") }),
    Effect.mapError(
      ({ message }) => new SetupFailed({ message: endOf(message) })
    )
  );

const keepDeployedContainer = ["--containers-rollout", "none"];

export const deployWorker = ({
  config,
  secrets,
}: {
  readonly config: InstanceConfig;
  readonly secrets: InstanceSecrets;
}) =>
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
      yield* runWranglerStep([
        "deploy",
        "--config",
        configFile,
        ...(Object.keys(secrets).length === 0
          ? []
          : ["--secrets-file", secretsFile]),
        ...(config.containers === undefined ? keepDeployedContainer : []),
        "--message",
        "billy setup",
      ]).pipe(
        Effect.mapError(
          ({ message }) =>
            new SetupFailed({ message: withoutSecretValues(message, secrets) })
        )
      );
    })
  );
