import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { Effect } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";

import { deployedCommitOf, readReleaseIn, shippedVar } from "./release.ts";

let clone = "";

const git = (...args: readonly string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
    { cwd: clone, encoding: "utf-8" }
  ).trim();

const writeSearch = (provider: string) => {
  writeFileSync(
    nodePath.join(clone, "apps", "agent", "wrangler.jsonc"),
    `{ "vars": { "WEB_SEARCH_PROVIDER": "${provider}" }, }`
  );
};

const commitSearch = (provider: string) => {
  writeSearch(provider);
  git("add", ".");
  git("commit", "--quiet", "--no-verify", "--message", provider);
  return git("rev-parse", "HEAD");
};

const read = () => Effect.runPromise(readReleaseIn(clone));

beforeEach(() => {
  clone = mkdtempSync(nodePath.join(tmpdir(), "billy-release-test-"));
  mkdirSync(nodePath.join(clone, "apps", "agent"), { recursive: true });
  git("init", "--quiet");
});

afterEach(() => {
  rmSync(clone, { recursive: true, force: true });
});

it("compares the clone with the version that runs", async () => {
  const first = commitSearch("exa");
  const second = commitSearch("ceramic");
  git("checkout", "--quiet", "-b", "other", first);
  const other = commitSearch("linkup");
  git("checkout", "--quiet", "-");

  const newer = await read();
  git("checkout", "--quiet", first);
  const older = await read();

  expect(newer.commit).toBe(second);
  expect(newer.ageComparedTo(second)).toBe("same");
  expect(newer.ageComparedTo(first)).toBe("newer");
  expect(newer.ageComparedTo(other)).toBe("unknown");
  expect(newer.ageComparedTo("f".repeat(40))).toBe("unknown");
  expect(newer.ageComparedTo("--help")).toBe("unknown");
  expect(older.ageComparedTo(second)).toBe("older");
});

it("keeps an edit of the clone apart from the committed value", async () => {
  const commit = commitSearch("exa");
  const clean = await read();
  writeSearch("ceramic");
  const edited = await read();

  expect(deployedCommitOf(clean)).toBe(commit);
  expect(deployedCommitOf(edited)).toBe("");
  expect(edited.commit).toBe(commit);
  expect(shippedVar(edited.shipped, "WEB_SEARCH_PROVIDER")).toBe("ceramic");
  expect(shippedVar(edited.committed, "WEB_SEARCH_PROVIDER")).toBe("exa");
});
