import { randomBytes } from "node:crypto";

import { Effect, Redacted } from "effect";

import { modelSecretOf } from "./model-choice.ts";
import type { ModelChoice } from "./model-choice.ts";

const keyBytes = 32;

const newKey = (encoding: "base64" | "base64url") =>
  randomBytes(keyBytes).toString(encoding);

export type InstanceSecrets = Readonly<Record<string, Redacted.Redacted>>;

export const newInstanceSecrets = ({
  botToken,
  operatorToken,
  model,
}: {
  readonly botToken: Redacted.Redacted;
  readonly operatorToken: Redacted.Redacted;
  readonly model: ModelChoice;
}): Effect.Effect<InstanceSecrets> =>
  Effect.sync(() => ({
    TELEGRAM_BOT_TOKEN: botToken,
    OPERATOR_TOKEN: operatorToken,
    TELEGRAM_WEBHOOK_SECRET: Redacted.make(newKey("base64url")),
    MCP_SEALING_KEYS: Redacted.make(`key-1:${newKey("base64")}`),
    OWNER_PROOF_TOKEN_KEY: Redacted.make(newKey("base64")),
    ...modelSecretOf(model),
  }));

export const withoutSecretValues = (text: string, secrets: InstanceSecrets) => {
  let shown = text;
  for (const secret of Object.values(secrets)) {
    shown = shown.replaceAll(Redacted.value(secret), "(hidden)");
  }
  return shown;
};
