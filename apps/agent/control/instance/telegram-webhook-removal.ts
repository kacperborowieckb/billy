import { Data, Duration, Effect, Redacted, Schedule, Schema } from "effect";

import { TelegramWebhookRemovalSchema } from "../../src/edge/operator-contract.ts";
import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { fetchText } from "../cloudflare/cloudflare-request.ts";
import { giveWorkerOperatorToken, newOperatorToken } from "./operator-token.ts";
import { readSubdomain, workerUrlOf } from "./worker-address.ts";

const removalPath = "/operator/telegram-webhook/remove";

const waitForNewToken = Schedule.spaced(Duration.seconds(2)).pipe(
  Schedule.upTo({ times: 30 })
);

class NewTokenNotUsedYet extends Data.TaggedError("NewTokenNotUsedYet") {}

const replaceOperatorToken = Effect.fnUntraced(function* replaceOperatorToken(
  api: AccountApi,
  worker: string
) {
  const token = yield* newOperatorToken;
  yield* giveWorkerOperatorToken(api, worker, token);
  return token;
});

const askWorker = Effect.fnUntraced(function* askWorker(
  workerUrl: string,
  token: Redacted.Redacted
) {
  const { status, text } = yield* fetchText(new URL(removalPath, workerUrl), {
    method: "POST",
    headers: { Authorization: `Bearer ${Redacted.value(token)}` },
  });
  if (status === 401) {
    return yield* new NewTokenNotUsedYet();
  }
  return yield* Schema.decodeUnknownEffect(
    Schema.fromJsonString(TelegramWebhookRemovalSchema)
  )(text);
});

export type WebhookResult =
  | "not-removed"
  | (typeof TelegramWebhookRemovalSchema.Type)["webhook"];

export const removeTelegramWebhook = Effect.fnUntraced(
  function* removeTelegramWebhook(api: AccountApi, worker: string) {
    const { subdomain } = yield* readSubdomain(api);
    const token = yield* replaceOperatorToken(api, worker);
    const { webhook } = yield* askWorker(
      workerUrlOf(worker, subdomain),
      token
    ).pipe(
      Effect.retry({
        while: (failure) => failure instanceof NewTokenNotUsedYet,
        schedule: waitForNewToken,
      })
    );
    return webhook satisfies WebhookResult as WebhookResult;
  },
  Effect.orElseSucceed((): WebhookResult => "not-removed")
);
