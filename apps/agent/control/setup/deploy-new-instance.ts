import { Console, Effect, Option } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import type { InstanceNames } from "../instance/instance-names.ts";
import {
  newOperatorToken,
  saveOperatorTokenFile,
} from "../instance/operator-token.ts";
import {
  askForBot,
  askForModel,
  waitUntilAccountIsReady,
} from "./ask-for-values.ts";
import { applyDirectoryMigrations, deployWorker } from "./deploy-instance.ts";
import { commitOfCleanCheckout } from "./deployed-commit.ts";
import { instanceConfigOf } from "./instance-config.ts";
import { newInstanceSecrets } from "./instance-secrets.ts";
import {
  directoryHasOwners,
  findDatabase,
  makeBucketWhenMissing,
  makeDatabaseWhenMissing,
} from "./instance-stores.ts";
import { modelVarsOf } from "./model-choice.ts";
import { SetupFailed } from "./setup-failed.ts";
import type { SetupQuestions } from "./setup-questions.ts";
import { commandsOf, halfDeletedText } from "./setup-texts.ts";
import { readShippedConfig, shippedVar } from "./shipped-config.ts";

const stopWhenHalfDeleted = Effect.fnUntraced(function* stopWhenHalfDeleted(
  api: AccountApi,
  names: InstanceNames
) {
  const database = yield* findDatabase(api, names);
  if (
    Option.isSome(database) &&
    (yield* directoryHasOwners(api, database.value.uuid))
  ) {
    return yield* new SetupFailed({ message: halfDeletedText(names.instance) });
  }
});

export interface NewInstance {
  readonly api: AccountApi;
  readonly names: InstanceNames;
  readonly folder: string;
  readonly questions: SetupQuestions;
  readonly readWorkerUrl: Effect.Effect<string, SetupFailed>;
}

export const deployNewInstance = Effect.fnUntraced(function* deployNewInstance({
  api,
  names,
  folder,
  questions,
  readWorkerUrl,
}: NewInstance) {
  const shipped = yield* readShippedConfig;
  const accountId = api.account.id;
  const advice = `Run ${commandsOf(names.instance).setup} again.`;

  yield* stopWhenHalfDeleted(api, names);
  yield* waitUntilAccountIsReady(api, questions);
  const workerUrl = yield* readWorkerUrl;
  const bot = yield* askForBot(
    shippedVar(shipped, "TELEGRAM_API_URL"),
    questions
  );
  const model = yield* askForModel(
    {
      accountId,
      anthropicApiUrl: shippedVar(shipped, "ANTHROPIC_API_URL"),
    },
    questions
  );

  yield* Console.log("\nMaking the database and the file storage...");
  yield* makeBucketWhenMissing(api, names);
  const databaseId = yield* makeDatabaseWhenMissing(api, names);
  const config = instanceConfigOf({
    shipped,
    names,
    accountId,
    databaseId,
    vars: {
      ...modelVarsOf(model.path, accountId),
      EDGE_PUBLIC_URL: workerUrl,
      DEPLOYED_COMMIT: yield* commitOfCleanCheckout,
    },
  });
  yield* applyDirectoryMigrations(config, advice);

  yield* Console.log("Deploying Billy...");
  const operatorToken = yield* newOperatorToken;
  yield* saveOperatorTokenFile(folder, operatorToken);
  const secrets = yield* newInstanceSecrets({
    botToken: bot.token,
    operatorToken,
    model,
  });
  yield* deployWorker({ config, secrets }, advice);
  return { operatorToken, mayMoveBot: bot.mayMove };
});
