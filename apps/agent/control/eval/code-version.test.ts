import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTestDirectory } from "../test-directory.ts";
import { readCodeVersion, renderCodeVersion } from "./code-version.ts";

const gitHookVariables = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"];

const git = (directory: string, args: readonly string[]) =>
  execFileSync("git", args, { cwd: directory, encoding: "utf-8" }).trim();

const makeRepositoryWithOneCommit = () => {
  const directory = makeTestDirectory("billy-code-version-");
  writeFileSync(nodePath.join(directory, "instruction.txt"), "first text");
  git(directory, ["init", "--quiet"]);
  git(directory, ["add", "."]);
  git(directory, [
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "--message=First",
  ]);
  return directory;
};

describe("code version of an Eval", () => {
  beforeEach(() => {
    for (const name of gitHookVariables) {
      vi.stubEnv(name, undefined);
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("names the commit and tells a clean tree from a changed one", () => {
    const directory = makeRepositoryWithOneCommit();
    const commit = git(directory, ["rev-parse", "HEAD"]);

    const clean = Effect.runSync(readCodeVersion(directory));
    writeFileSync(nodePath.join(directory, "instruction.txt"), "second text");
    const changed = Effect.runSync(readCodeVersion(directory));

    expect(clean).toStrictEqual({ commit, uncommittedChanges: false });
    expect(renderCodeVersion(clean)).toBe(
      `Code: commit ${commit}, no uncommitted changes.`
    );
    expect(changed).toStrictEqual({ commit, uncommittedChanges: true });
    expect(renderCodeVersion(changed)).toBe(
      `Code: commit ${commit}, with uncommitted changes.`
    );
  });

  it("counts a new file that Git does not track as a change", () => {
    const directory = makeRepositoryWithOneCommit();
    writeFileSync(nodePath.join(directory, "new-case.ts"), "");

    expect(
      Effect.runSync(readCodeVersion(directory)).uncommittedChanges
    ).toBeTruthy();
  });

  it("fails when the folder has no commit", () => {
    const directory = makeTestDirectory("billy-no-commit-");
    git(directory, ["init", "--quiet"]);

    const failure = Effect.runSync(Effect.flip(readCodeVersion(directory)));

    expect(failure.message).toContain("The Eval did not start");
  });
});
