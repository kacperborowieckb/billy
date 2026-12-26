import { randomBytes } from "node:crypto";

import { Effect, Redacted } from "effect";

import { modelSecretOf } from "./model-choice.ts";
import type { ModelChoice } from "./model-choice.ts";

const keyBytes = 32;

const newKey = (encoding: "base64" | "base64url") =>
  randomBytes(keyBytes).toString(encoding);

export type InstanceSecrets = Readonly<Record<string, Redacted.Redacted>>;

const secretMakers: Readonly<Record<string, () => string>> = {
  OPERATOR_TOKEN: () => newKey("base64url"),
  TELEGRAM_WEBHOOK_SECRET: () => newKey("base64url"),
  MCP_SEALING_KEYS: () => `key-1:${newKey("base64")}`,
  OWNER_PROOF_TOKEN_KEY: () => newKey("base64"),
};

export const ownSecretsMissingFrom = (
  secretNames: ReadonlySet<string>
): Effect.Effect<InstanceSecrets> =>
  Effect.sync(() =>
    Object.fromEntries(
      Object.entries(secretMakers)
        .filter(([name]) => !secretNames.has(name))
        .map(([name, make]) => [name, Redacted.make(make())])
    )
  );

export const newInstanceSecrets = ({
  botToken,
  operatorToken,
  model,
}: {
  readonly botToken: Redacted.Redacted;
  readonly operatorToken: Redacted.Redacted;
  readonly model: ModelChoice;
}): Effect.Effect<InstanceSecrets> =>
  ownSecretsMissingFrom(new Set()).pipe(
    Effect.map((ownSecrets) => ({
      ...ownSecrets,
      TELEGRAM_BOT_TOKEN: botToken,
      OPERATOR_TOKEN: operatorToken,
      ...modelSecretOf(model),
    }))
  );

export const withoutSecretValues = (text: string, secrets: InstanceSecrets) => {
  let shown = text;
  for (const secret of Object.values(secrets)) {
    shown = shown.replaceAll(Redacted.value(secret), "(hidden)");
  }
  return shown;
};
