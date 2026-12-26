import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Effect, Option, Redacted } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";

const operatorTokenBytes = 32;

export const newOperatorToken = Effect.sync(() =>
  Redacted.make(randomBytes(operatorTokenBytes).toString("base64url"))
);

export const operatorTokenFileIn = (folder: string) =>
  nodePath.join(folder, "operator-token");

export const readOperatorTokenFile = (folder: string) =>
  Effect.try(() =>
    readFileSync(operatorTokenFileIn(folder), "utf-8").trim()
  ).pipe(
    Effect.option,
    Effect.map(Option.filter((token) => token !== "")),
    Effect.map(Option.map((token) => Redacted.make(token)))
  );

export const saveOperatorTokenFile = (
  folder: string,
  token: Redacted.Redacted
) =>
  Effect.sync(() => {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const file = operatorTokenFileIn(folder);
    rmSync(file, { force: true });
    writeFileSync(file, `${Redacted.value(token)}\n`, { mode: 0o600 });
  });

export const giveWorkerOperatorToken = (
  api: AccountApi,
  worker: string,
  token: Redacted.Redacted
) =>
  api.change({
    method: "PUT",
    path: `workers/scripts/${worker}/secrets`,
    body: {
      name: "OPERATOR_TOKEN",
      text: Redacted.value(token),
      type: "secret_text",
    },
  });
