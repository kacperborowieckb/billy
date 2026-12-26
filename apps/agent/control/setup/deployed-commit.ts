import { execFileSync } from "node:child_process";

import { Effect } from "effect";

import { repositoryRoot } from "../workspace.ts";

const git = (...args: readonly string[]) =>
  execFileSync("git", args, {
    cwd: repositoryRoot,
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();

export const commitOfCleanCheckout = Effect.try(() =>
  git("status", "--porcelain") === "" ? git("rev-parse", "HEAD") : ""
).pipe(Effect.orElseSucceed(() => ""));
