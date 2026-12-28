import { execFile } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import nodePath from "node:path";
import { promisify } from "node:util";

import { Data, Effect } from "effect";

import { repositoryRoot } from "../workspace.ts";
import type { ProofLog } from "./proof-log.ts";

const run = promisify(execFile);

export class CloneNotPrepared extends Data.TaggedError("CloneNotPrepared")<{
  readonly message: string;
}> {}

const replacements = (standInUrl: string) =>
  [
    [
      '"TELEGRAM_API_URL": "https://api.telegram.org"',
      `"TELEGRAM_API_URL": "${standInUrl}/telegram"`,
    ],
    [
      '"ANTHROPIC_API_URL": "https://api.anthropic.com/v1"',
      `"ANTHROPIC_API_URL": "${standInUrl}/anthropic/v1"`,
    ],
    [
      '"compatibility_flags": ["nodejs_compat"]',
      '"compatibility_flags": ["nodejs_compat", "global_fetch_strictly_public"]',
    ],
  ] as const;

export const pointCloneAtStandIn = (folder: string, standInUrl: string) =>
  Effect.try({
    try: () => {
      const configPath = nodePath.join(
        folder,
        "apps",
        "agent",
        "wrangler.jsonc"
      );
      let text = readFileSync(configPath, "utf-8");
      for (const [from, to] of replacements(standInUrl)) {
        if (!text.includes(from)) {
          throw new Error(`${from} is not in wrangler.jsonc`);
        }
        text = text.replace(from, to);
      }
      writeFileSync(configPath, text);
    },
    catch: (failure) =>
      new CloneNotPrepared({
        message: `The clone could not be pointed at the stand-in. ${String(failure)}`,
      }),
  });

export const putClone = Effect.fnUntraced(function* putClone({
  folder,
  log,
}: {
  readonly folder: string;
  readonly log: ProofLog;
}) {
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      log.note(`[proof] removing the clone ${folder}`);
      rmSync(folder, { recursive: true, force: true });
    })
  );
  log.note(`[proof] cloning ${repositoryRoot} into ${folder}`);
  yield* Effect.tryPromise({
    try: () => run("git", ["clone", "--quiet", repositoryRoot, folder]),
    catch: (failure) =>
      new CloneNotPrepared({ message: `git clone failed. ${String(failure)}` }),
  });
});
