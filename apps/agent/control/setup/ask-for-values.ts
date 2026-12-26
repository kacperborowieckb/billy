import { Console, Effect } from "effect";
import type { Redacted } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { readinessOf, requirements } from "./account-readiness.ts";
import type { Requirement } from "./account-readiness.ts";
import { checkModelChoice } from "./check-model-choice.ts";
import type { ModelServices } from "./check-model-choice.ts";
import { checkTelegramBot } from "./check-telegram-bot.ts";
import type { ModelChoice } from "./model-choice.ts";
import type { SetupQuestions } from "./setup-questions.ts";
import { botGuide, missingTexts, modelGuides } from "./setup-texts.ts";
import { ValueNotAccepted } from "./value-not-accepted.ts";

const isNotAccepted = (failure: unknown): failure is ValueNotAccepted =>
  failure instanceof ValueNotAccepted;

const addressShownFor = (webhookUrl: string) =>
  URL.canParse(webhookUrl) ? new URL(webhookUrl).origin : "a different address";

const untilAccepted = <A, E, R>(ask: Effect.Effect<A, E, R>) =>
  ask.pipe(
    Effect.tapError((failure) =>
      isNotAccepted(failure) ? Console.log(failure.message) : Effect.void
    ),
    Effect.retry({ while: isNotAccepted })
  );

const waitUntilReady = Effect.fnUntraced(function* waitUntilReady(
  api: AccountApi,
  questions: SetupQuestions,
  requirement: Requirement
) {
  while ((yield* readinessOf(api, requirement)) === "missing") {
    yield* Console.log(`\n${missingTexts[requirement]}`);
    if ((yield* questions.askAfterMissing(requirement)) === "go-on") {
      return;
    }
  }
});

export const waitUntilAccountIsReady = (
  api: AccountApi,
  questions: SetupQuestions
) =>
  Effect.forEach(
    requirements,
    (requirement) => waitUntilReady(api, questions, requirement),
    { discard: true }
  );

export interface ChosenBot {
  readonly token: Redacted.Redacted;
  readonly username: string;
  readonly mayMove: boolean;
}

const askForUsableBot = Effect.fnUntraced(function* askForUsableBot(
  telegramApiUrl: string,
  questions: SetupQuestions
) {
  for (;;) {
    const token = yield* questions.askForBotToken;
    const { username, webhookUrl } = yield* checkTelegramBot(
      telegramApiUrl,
      token
    );
    yield* Console.log(`Telegram knows the bot @${username}.`);
    if (webhookUrl === "") {
      return { token, username, mayMove: false } satisfies ChosenBot;
    }
    if (yield* questions.confirmBotMove(addressShownFor(webhookUrl))) {
      return { token, username, mayMove: true } satisfies ChosenBot;
    }
    yield* Console.log("Paste the token of a different bot.");
  }
});

export const askForBot = (telegramApiUrl: string, questions: SetupQuestions) =>
  Console.log(botGuide).pipe(
    Effect.andThen(untilAccepted(askForUsableBot(telegramApiUrl, questions)))
  );

export const askForModel = Effect.fnUntraced(function* askForModel(
  services: ModelServices,
  questions: SetupQuestions
) {
  yield* Console.log("");
  const path = yield* questions.askForModelPath;
  yield* Console.log(modelGuides[path]);
  return yield* untilAccepted(
    questions.askForModelSecret(path).pipe(
      Effect.map((secret): ModelChoice => ({ path, secret })),
      Effect.tap((choice) => checkModelChoice(services, choice)),
      Effect.tap(() => Console.log("It works."))
    )
  );
});
