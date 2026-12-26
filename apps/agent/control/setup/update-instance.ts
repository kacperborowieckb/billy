import { Console, Effect, Option, Schema } from "effect";

import {
  modelPaths,
  modelPathVar,
  modelSecretNameOf,
} from "../../src/model-gateway/model-access.ts";
import type { ModelPath } from "../../src/model-gateway/model-access.ts";
import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import type { InstanceNames } from "../instance/instance-names.ts";
import type { InstanceWorker } from "../instance/instance-worker.ts";
import { hasPreviewUrls } from "../instance/worker-address.ts";
import { askForModel } from "./ask-for-values.ts";
import { stopWhenCloneIsOlder } from "./check-version.ts";
import {
  adviseOnFailure,
  applyDirectoryMigrations,
  deployWorker,
} from "./deploy-instance.ts";
import { finishStoppedDeploy } from "./finish-deploy.ts";
import { instanceConfigOf } from "./instance-config.ts";
import { ownSecretsMissingFrom } from "./instance-secrets.ts";
import {
  isSameValue,
  mergeSettings,
  readSetupRecord,
} from "./instance-settings.ts";
import type { Values } from "./instance-settings.ts";
import {
  deployedCommitVar,
  firstVarsOf,
  stopWhenVarIsUnusable,
  varsOfInstance,
  without,
  withoutReleaseVars,
  withReleaseVars,
} from "./instance-vars.ts";
import { modelSecretOf, varsAfterModelChange } from "./model-choice.ts";
import type { ModelChoice } from "./model-choice.ts";
import type { Release } from "./release.ts";
import {
  adviceAfterFailedUpdate,
  readDeployment,
  runsNewestVersion,
} from "./running-deployment.ts";
import { SetupFailed } from "./setup-failed.ts";
import type { SetupQuestions } from "./setup-questions.ts";
import {
  commandsOf,
  keptSettingsText,
  replacedByEditText,
} from "./setup-texts.ts";

export interface InstanceUpdate {
  readonly api: AccountApi;
  readonly names: InstanceNames;
  readonly worker: InstanceWorker;
  readonly workerUrl: string;
  readonly release: Release;
  readonly questions: SetupQuestions;
  readonly changesModel: boolean;
}

const textIn = (vars: Values, name: string) => String(vars[name] ?? "");

const modelPathIn = (vars: Values): ModelPath | undefined =>
  Option.getOrUndefined(
    Schema.decodeUnknownOption(Schema.Literals(modelPaths))(vars[modelPathVar])
  );

const settingsAfterUpdate = ({
  api,
  worker,
  workerUrl,
  release,
}: InstanceUpdate) => {
  const { vars: running, secretNames } = worker;
  const shipped = without(
    secretNames,
    firstVarsOf({
      release,
      modelPath: modelPathIn(running) ?? "ai-gateway",
      accountId: api.account.id,
      workerUrl,
    })
  );
  return mergeSettings({
    running: withoutReleaseVars(running),
    shipped,
    committed: withoutReleaseVars(release.committed.vars ?? {}),
    record: readSetupRecord(running),
    instanceVars: varsOfInstance,
  });
};

const askForNewModel = Effect.fnUntraced(function* askForNewModel(
  { api, worker, questions, changesModel }: InstanceUpdate,
  vars: Values
) {
  const path = modelPathIn(vars);
  const hasSecret =
    path !== undefined && worker.secretNames.has(modelSecretNameOf[path]);
  if (!changesModel && hasSecret) {
    return Option.none<ModelChoice>();
  }
  return Option.some(
    yield* askForModel(
      {
        accountId: api.account.id,
        anthropicApiUrl: textIn(vars, "ANTHROPIC_API_URL"),
      },
      questions
    )
  );
});

const configOf = (
  {
    api: { account },
    names,
    worker: { bucket, runtimeSettings },
    release: { shipped },
  }: InstanceUpdate,
  { databaseId, vars }: { readonly databaseId: string; readonly vars: Values }
) =>
  instanceConfigOf({
    shipped,
    names,
    accountId: account.id,
    databaseId,
    bucket,
    vars,
    runtimeSettings,
  });

const databaseIdOf = ({ databaseId, name }: InstanceWorker) =>
  databaseId === undefined
    ? Effect.fail(
        new SetupFailed({
          message: `The Worker ${name} has no Directory, so setup changed nothing.`,
        })
      )
    : Effect.succeed(databaseId);

const planUpdate = Effect.fnUntraced(function* planUpdate(
  update: InstanceUpdate
) {
  const { api, worker, release } = update;
  const { vars: settings, kept, replacedByEdit } = settingsAfterUpdate(update);
  const model = yield* askForNewModel(update, settings);
  const vars = Option.match(model, {
    onNone: () => settings,
    onSome: ({ path }) =>
      varsAfterModelChange(settings, {
        path,
        accountId: api.account.id,
        shipped: release.shipped,
      }),
  });
  yield* stopWhenVarIsUnusable(vars, worker.secretNames);
  const secrets = {
    ...(yield* ownSecretsMissingFrom(worker.secretNames)),
    ...Option.match(model, { onNone: () => ({}), onSome: modelSecretOf }),
  };
  return {
    vars: withReleaseVars(vars, release),
    secrets,
    kept,
    replacedByEdit,
  };
});

type UpdatePlan = Effect.Success<ReturnType<typeof planUpdate>>;

const hasNothingToDeploy = (
  { worker, release }: InstanceUpdate,
  { vars, secrets }: UpdatePlan
) =>
  release.commit !== undefined &&
  release.isClean &&
  Object.keys(secrets).length === 0 &&
  isSameValue(vars, worker.vars);

export const updateInstance = Effect.fnUntraced(function* updateInstance(
  update: InstanceUpdate
) {
  const { api, names, worker, release, questions } = update;
  const { instance } = names;
  yield* stopWhenCloneIsOlder(
    release,
    readSetupRecord(worker.vars)?.commit ??
      textIn(worker.vars, deployedCommitVar),
    { instance, confirmUnknownVersion: questions.confirmUnknownVersion }
  );
  const databaseId = yield* databaseIdOf(worker);
  const plan = yield* planUpdate(update);
  const { vars, secrets, kept, replacedByEdit } = plan;
  const config = {
    ...configOf(update, { databaseId, vars }),
    preview_urls: yield* hasPreviewUrls(api, worker.name),
  };

  if (
    hasNothingToDeploy(update, plan) &&
    (yield* runsNewestVersion(api, worker.name))
  ) {
    yield* finishStoppedDeploy(
      api,
      config,
      `Run ${commandsOf(instance).setup} again.`
    );
    return { change: "up-to-date" } as const;
  }

  if (!release.isClean) {
    yield* Console.log(
      "This clone has changes that are in no commit. Setup deploys them too."
    );
  }
  if (replacedByEdit.length > 0) {
    yield* Console.log(replacedByEditText(replacedByEdit));
  }
  if (kept.length > 0) {
    yield* Console.log(keptSettingsText(kept));
  }
  const earlier = yield* readDeployment(api, worker.name);
  const withAdvice = adviseOnFailure(
    adviceAfterFailedUpdate(api, names, earlier)
  );
  yield* Console.log("Updating the database...");
  yield* applyDirectoryMigrations(config).pipe(withAdvice);
  yield* Console.log("Deploying the new version of Billy...");
  yield* deployWorker({ config, secrets }).pipe(withAdvice);
  return { change: "updated", earlierVersionId: earlier.versionId } as const;
});
