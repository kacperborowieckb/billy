import { randomBytes } from "node:crypto";

import { Data, Duration, Effect, Redacted, Schedule, Schema } from "effect";

import { TelegramWebhookRemovalSchema } from "../../src/edge/operator-contract.ts";
import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { fetchText } from "../cloudflare/cloudflare-request.ts";

const removalPath = "/operator/telegram-webhook/remove";

const operatorTokenBytes = 32;

const waitForNewToken = Schedule.spaced(Duration.seconds(2)).pipe(
  Schedule.upTo({ times: 30 })
);

const SubdomainSchema = Schema.Struct({ subdomain: Schema.String });

class NewTokenNotUsedYet extends Data.TaggedError("NewTokenNotUsedYet") {}

const replaceOperatorToken = Effect.fnUntraced(function* replaceOperatorToken(
  api: AccountApi,
  worker: string
) {
  const token = Redacted.make(
    randomBytes(operatorTokenBytes).toString("base64url")
  );
  yield* api.change({
    method: "PUT",
    path: `workers/scripts/${worker}/secrets`,
    body: {
      name: "OPERATOR_TOKEN",
      text: Redacted.value(token),
      type: "secret_text",
    },
  });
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
    const { subdomain } = yield* api.read("workers/subdomain", SubdomainSchema);
    const token = yield* replaceOperatorToken(api, worker);
    const { webhook } = yield* askWorker(
      `https://${worker}.${subdomain}.workers.dev`,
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
