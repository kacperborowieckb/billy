import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Effect, Option } from "effect";
import { experimental_readRawConfig } from "wrangler";
import type { Unstable_RawConfig } from "wrangler";

import { withWorkDirectory } from "../work-directory.ts";
import { repositoryRoot, wranglerConfigPath } from "../workspace.ts";

export type ShippedConfig = Unstable_RawConfig;

export type CloneAge = "newer" | "older" | "same" | "unknown";

export interface Release {
  readonly shipped: ShippedConfig;
  readonly committed: ShippedConfig;
  readonly commit: string | undefined;
  readonly isClean: boolean;
  readonly ageComparedTo: (runningCommit: string) => CloneAge;
}

type Git = (...args: readonly string[]) => Option.Option<string>;

const gitIn =
  (repository: string): Git =>
  (...args) => {
    try {
      return Option.some(
        execFileSync("git", args, {
          cwd: repository,
          encoding: "utf-8",
          stdio: ["ignore", "pipe", "ignore"],
        })
      );
    } catch {
      return Option.none();
    }
  };

const isFullCommit = (text: string) => /^[0-9a-f]{40}$/u.test(text);

const isIn = (git: Git, earlier: string, later: string) =>
  Option.isSome(git("merge-base", "--is-ancestor", earlier, later));

const ageIn =
  (git: Git, commit: string | undefined) =>
  (runningCommit: string): CloneAge => {
    if (commit === undefined || !isFullCommit(runningCommit)) {
      return "unknown";
    }
    if (commit === runningCommit) {
      return "same";
    }
    if (isIn(git, runningCommit, commit)) {
      return "newer";
    }
    return isIn(git, commit, runningCommit) ? "older" : "unknown";
  };

const readConfigFile = (config: string): ShippedConfig =>
  experimental_readRawConfig({ config }).rawConfig;

const configPath = nodePath
  .relative(repositoryRoot, wranglerConfigPath)
  .replaceAll(nodePath.sep, "/");

const readCommittedConfig = (git: Git, shipped: ShippedConfig) =>
  Option.match(git("show", `HEAD:${configPath}`), {
    onNone: () => Effect.succeed(shipped),
    onSome: (text) =>
      withWorkDirectory("billy-release-", (folder) =>
        Effect.sync(() => {
          const file = nodePath.join(folder, "wrangler.jsonc");
          writeFileSync(file, text);
          return readConfigFile(file);
        })
      ),
  });

export const readReleaseIn = Effect.fnUntraced(function* readReleaseIn(
  repository: string
) {
  const git = gitIn(repository);
  const commit = Option.getOrUndefined(
    Option.map(git("rev-parse", "HEAD"), (text) => text.trim())
  );
  const isClean = Option.contains(git("status", "--porcelain"), "");
  const shipped = readConfigFile(nodePath.join(repository, configPath));
  return {
    shipped,
    committed: isClean ? shipped : yield* readCommittedConfig(git, shipped),
    commit,
    isClean,
    ageComparedTo: ageIn(git, commit),
  } satisfies Release;
});

export const readRelease = readReleaseIn(repositoryRoot);

export const deployedCommitOf = ({ commit = "", isClean }: Release) =>
  isClean ? commit : "";

export const shippedVar = ({ vars }: ShippedConfig, name: string) =>
  String(vars?.[name] ?? "");
