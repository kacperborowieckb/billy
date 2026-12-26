import { Effect, Redacted } from "effect";

import type { ModelPath } from "../../src/model-gateway/model-access.ts";
import { fetchText } from "../cloudflare/cloudflare-request.ts";
import type { ModelChoice } from "./model-choice.ts";
import { ValueNotAccepted } from "./value-not-accepted.ts";

export interface ModelServices {
  readonly accountId: string;
  readonly anthropicApiUrl: string;
}

interface SecretCheck {
  readonly service: string;
  readonly refusedAdvice: string;
  readonly urlOf: (services: ModelServices) => string;
  readonly headers: Readonly<Record<string, string>>;
}

const checks: Readonly<Record<ModelPath, SecretCheck>> = {
  anthropic: {
    service: "Anthropic",
    refusedAdvice:
      "Anthropic refused this key. Make a key for one workspace at https://platform.claude.com/settings/keys and paste it.",
    urlOf: ({ anthropicApiUrl }) => `${anthropicApiUrl}/models?limit=1`,
    headers: { "anthropic-version": "2023-06-01" },
  },
  "ai-gateway": {
    service: "Cloudflare",
    refusedAdvice:
      "Cloudflare refused this token. It must be a token of the same Cloudflare account with the permission Workers AI Read. Make a new one and paste it.",
    urlOf: ({ accountId }) =>
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/models/search?per_page=1`,
    headers: {},
  },
};

const refusedStatuses: ReadonlySet<number> = new Set([400, 401, 403]);

const isHeaderValue = (secret: string) => /^[\w.~+/=-]+$/u.test(secret);

export const checkModelChoice = Effect.fnUntraced(function* checkModelChoice(
  services: ModelServices,
  { path, secret }: ModelChoice
) {
  const { service, refusedAdvice, urlOf, headers } = checks[path];
  if (!isHeaderValue(Redacted.value(secret))) {
    return yield* new ValueNotAccepted({ message: refusedAdvice });
  }
  const { status } = yield* fetchText(new URL(urlOf(services)), {
    headers: { ...headers, Authorization: `Bearer ${Redacted.value(secret)}` },
  }).pipe(
    Effect.mapError(
      () =>
        new ValueNotAccepted({
          message: `${service} did not answer. Check the network and paste the value again.`,
        })
    )
  );
  if (refusedStatuses.has(status)) {
    return yield* new ValueNotAccepted({ message: refusedAdvice });
  }
  if (status !== 200) {
    return yield* new ValueNotAccepted({
      message: `${service} could not check the value now (${status}). Wait a minute and paste it again.`,
    });
  }
});
