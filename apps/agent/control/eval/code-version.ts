import { execFileSync } from "node:child_process";

import { Data, Effect } from "effect";

import { repositoryRoot } from "../workspace.ts";

export interface CodeVersion {
  readonly commit: string;
  readonly uncommittedChanges: boolean;
}

export class CodeVersionNotRead extends Data.TaggedError("CodeVersionNotRead")<{
  readonly reason: string;
}> {
  override get message() {
    return `The Eval did not start, because Git did not give the commit of the code: ${this.reason}`;
  }
}

const git = (directory: string, args: readonly string[]) =>
  execFileSync("git", args, {
    cwd: directory,
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

export const readCodeVersion = (directory = repositoryRoot) =>
  Effect.try({
    try: (): CodeVersion => ({
      commit: git(directory, ["rev-parse", "HEAD"]),
      uncommittedChanges: git(directory, ["status", "--porcelain"]) !== "",
    }),
    catch: (cause) =>
      new CodeVersionNotRead({
        reason: cause instanceof Error ? cause.message : String(cause),
      }),
  });

export const renderCodeVersion = ({
  commit,
  uncommittedChanges,
}: CodeVersion) =>
  `Code: commit ${commit}, ${uncommittedChanges ? "with uncommitted changes" : "no uncommitted changes"}.`;
