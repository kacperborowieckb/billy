import { Data, Effect, Schema } from "effect";

import { TelegramWebhookSettingSchema } from "../../src/edge/operator-contract.ts";
import { fetchText } from "../cloudflare/cloudflare-request.ts";
import type { OperatorInstance } from "../operator-request.ts";
import { untilRequestSucceeds } from "./instance-connection.ts";
import { SetupFailed } from "./setup-failed.ts";
import type { SetupQuestions } from "./setup-questions.ts";

class WebhookNotSet extends Data.TaggedError("WebhookNotSet") {}

const decodeSetting = Schema.decodeUnknownEffect(
  Schema.fromJsonString(TelegramWebhookSettingSchema)
);

const setWebhook = (
  { workerUrl, token }: OperatorInstance,
  replaceOtherAddress: boolean
) =>
  fetchText(new URL("/operator/telegram-webhook/set", workerUrl), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ replaceOtherAddress }),
  }).pipe(
    Effect.flatMap(({ text }) => decodeSetting(text)),
    Effect.mapError(() => new WebhookNotSet()),
    Effect.retry(untilRequestSucceeds)
  );

export interface TelegramConnection {
  readonly instance: OperatorInstance;
  readonly mayMoveBot: boolean;
  readonly confirmBotMove: SetupQuestions["confirmBotMove"];
  readonly setupCommand: string;
  readonly deleteCommand: string;
  readonly worker: string;
}

export const connectTelegram = Effect.fnUntraced(
  function* connectTelegram({
    instance,
    mayMoveBot,
    confirmBotMove,
    deleteCommand,
  }: TelegramConnection) {
    const setting = yield* setWebhook(instance, mayMoveBot);
    if (setting.webhook === "set") {
      return setting.botUsername;
    }
    if (!(yield* confirmBotMove(setting.address))) {
      return yield* new SetupFailed({
        message: `The bot still sends its messages to ${setting.address}. To use a different bot, run ${deleteCommand}, which deletes all data of Billy, and then set him up again.`,
      });
    }
    const moved = yield* setWebhook(instance, true);
    return moved.webhook === "set"
      ? moved.botUsername
      : yield* new WebhookNotSet();
  },
  (effect, { setupCommand, worker }) =>
    effect.pipe(
      Effect.catchTag("WebhookNotSet", () =>
        Effect.fail(
          new SetupFailed({
            message: `Telegram did not connect the bot to Billy. Run ${setupCommand} again. If it fails again, the bot token is possibly old. Get the current token of the same bot from https://t.me/BotFather, give it to Billy with this command, and then run setup again. All data stays:\n  cd apps/agent && pnpm exec wrangler secret put TELEGRAM_BOT_TOKEN --name ${worker}`,
          })
        )
      )
    )
);
