import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const workspaceRoot = fileURLToPath(new URL("..", import.meta.url));
const generatedFile = "packages/billy-page/src/generated/telegram.ts";
const normalFile = "tools/example.mjs";
const unformattedSource = "export  const answer = {value:42}\n";

const isolatedEnvironment = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !(name.startsWith("GIT_") || name.startsWith("LEFTHOOK"))
    )
  ),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

const createRepositoryWithHook = (context) => {
  const repository = mkdtempSync(nodePath.join(tmpdir(), "pre-commit-hook-"));
  context.after(() => rmSync(repository, { force: true, recursive: true }));
  const options = {
    cwd: repository,
    encoding: "utf-8",
    env: isolatedEnvironment,
  };
  for (const file of [
    "lefthook.yml",
    "oxfmt.config.mts",
    "oxlint.config.mts",
    "package.json",
  ]) {
    copyFileSync(
      nodePath.join(workspaceRoot, file),
      nodePath.join(repository, file)
    );
  }
  symlinkSync(
    nodePath.join(workspaceRoot, "node_modules"),
    nodePath.join(repository, "node_modules")
  );
  const git = (...gitArguments) => execFileSync("git", gitArguments, options);
  git("init", "--quiet", "--initial-branch=main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  execFileSync("node_modules/.bin/lefthook", ["install"], options);
  const commit = (sources) => {
    for (const [file, source] of Object.entries(sources)) {
      const path = nodePath.join(repository, file);
      mkdirSync(nodePath.dirname(path), { recursive: true });
      writeFileSync(path, source);
    }
    git("add", "--", ...Object.keys(sources));
    return spawnSync("git", ["commit", "--message=Test"], options);
  };
  const committedSource = (file) => git("show", `HEAD:${file}`);
  return { commit, committedSource };
};

test("a commit of only generated files passes and keeps them unchanged", (context) => {
  const { commit, committedSource } = createRepositoryWithHook(context);

  const result = commit({ [generatedFile]: unformattedSource });

  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(committedSource(generatedFile), unformattedSource);
});

test("a commit of a normal file contains the fixes of the hook", (context) => {
  const { commit, committedSource } = createRepositoryWithHook(context);

  const result = commit({ [normalFile]: unformattedSource });

  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(
    committedSource(normalFile),
    "export const answer = { value: 42 };\n"
  );
});

test("a fault in a normal file stops the commit, also next to a generated file", (context) => {
  const { commit } = createRepositoryWithHook(context);

  const result = commit({
    [generatedFile]: unformattedSource,
    [normalFile]: "debugger;\n",
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /no-debugger/u);
});
