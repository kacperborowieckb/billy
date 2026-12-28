import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import nodePath from "node:path";
import { promisify } from "node:util";

import { Data, Effect } from "effect";

import { repositoryRoot } from "../workspace.ts";
import { settle } from "./cleanup-report.ts";
import type { CleanupReport } from "./cleanup-report.ts";
import { NotOwned } from "./not-owned.ts";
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
  report,
}: {
  readonly folder: string;
  readonly log: ProofLog;
  readonly report: CleanupReport;
}) {
  yield* Effect.try({
    try: () => mkdirSync(folder),
    catch: () =>
      new NotOwned({
        message: `The folder ${folder} exists already, so this run does not own it.`,
      }),
  });
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => log.note(`[proof] removing the clone ${folder}`)).pipe(
      Effect.andThen(
        settle(
          report,
          `The clone ${folder} is not removed`,
          Effect.try(() => rmSync(folder, { recursive: true, force: true }))
        )
      )
    )
  );
  log.note(`[proof] cloning ${repositoryRoot} into ${folder}`);
  yield* Effect.tryPromise({
    try: () => run("git", ["clone", "--quiet", repositoryRoot, folder]),
    catch: (failure) =>
      new CloneNotPrepared({ message: `git clone failed. ${String(failure)}` }),
  });
});
