import type { Effect, Redacted, Terminal } from "effect";
import { Prompt } from "effect/cli";

import type { ModelPath } from "../../src/model-gateway/model-access.ts";
import type { Requirement } from "./account-readiness.ts";
import { shortCommit } from "./setup-texts.ts";

type Answer<A> = Effect.Effect<A, Terminal.QuitError, Prompt.Environment>;

export type AfterMissing = "check-again" | "go-on";

export interface SetupQuestions {
  readonly askAfterMissing: (requirement: Requirement) => Answer<AfterMissing>;
  readonly askForBotToken: Answer<Redacted.Redacted>;
  readonly confirmBotMove: (address: string) => Answer<boolean>;
  readonly confirmUnknownVersion: (commit: string) => Answer<boolean>;
  readonly askForModelPath: Answer<ModelPath>;
  readonly askForModelSecret: (path: ModelPath) => Answer<Redacted.Redacted>;
}

const checkAgain = {
  title: "I have done it, check again",
  value: "check-again",
} as const;

const goOn = {
  title: "My account has it already, go on",
  value: "go-on",
} as const;

const choicesAfterMissing: Readonly<
  Record<Requirement, Prompt.SelectOptions<AfterMissing>["choices"]>
> = {
  "workers-paid": [checkAgain, goOn],
  r2: [checkAgain],
  subdomain: [checkAgain],
};

const secretNames: Readonly<Record<ModelPath, string>> = {
  anthropic: "The Anthropic API key",
  "ai-gateway": "The Cloudflare API token",
};

export const terminalQuestions: SetupQuestions = {
  askAfterMissing: (requirement) =>
    Prompt.run(
      Prompt.Select({
        message: "Ready?",
        choices: choicesAfterMissing[requirement],
      })
    ),
  askForBotToken: Prompt.run(Prompt.Password({ message: "The bot token" })),
  confirmBotMove: (address) =>
    Prompt.run(
      Prompt.Confirm({
        message: `This bot works for ${address} now. Move it to this Billy? It then stops there.`,
      })
    ),
  confirmUnknownVersion: (commit) =>
    Prompt.run(
      Prompt.Confirm({
        message: `Billy runs the version ${shortCommit(commit)}, and this clone does not contain it. The clone can be older, and an older version can damage his data. Is this clone the version that you want?`,
      })
    ),
  askForModelPath: Prompt.run(
    Prompt.Select<ModelPath>({
      message: "How does Billy pay for his model?",
      choices: [
        {
          title: "Anthropic API key (you pay Anthropic, no Web Search)",
          value: "anthropic",
        },
        {
          title: "Cloudflare credits (you pay Cloudflare, with Web Search)",
          value: "ai-gateway",
        },
      ],
    })
  ),
  askForModelSecret: (path) =>
    Prompt.run(Prompt.Password({ message: secretNames[path] })),
};
