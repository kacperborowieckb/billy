import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const driverPath = fileURLToPath(new URL("merge-catalog.mjs", import.meta.url));
const catalogPath = "docs/primitives/catalog.json";

const isolatedGitEnvironment = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))
  ),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

const createRepository = (context) => {
  const repository = mkdtempSync(nodePath.join(tmpdir(), "merge-catalog-"));
  context.after(() => rmSync(repository, { force: true, recursive: true }));
  const gitOptions = {
    cwd: repository,
    encoding: "utf-8",
    env: isolatedGitEnvironment,
  };
  const runGit = (gitArguments) => spawnSync("git", gitArguments, gitOptions);
  const git = (...gitArguments) =>
    execFileSync("git", gitArguments, gitOptions);
  git("init", "--quiet", "--initial-branch=main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("config", "merge.catalog.driver", `node ${driverPath} %O %A %B`);
  writeFileSync(
    nodePath.join(repository, ".gitattributes"),
    `${catalogPath} merge=catalog\n`
  );
  mkdirSync(nodePath.join(repository, "docs/primitives"), { recursive: true });
  const commitCatalog = (primitives, message) => {
    writeFileSync(
      nodePath.join(repository, catalogPath),
      `${JSON.stringify({ primitives }, null, 2)}\n`
    );
    git("add", "--all");
    git("commit", "--quiet", `--message=${message}`);
  };
  const readCatalogText = () =>
    readFileSync(nodePath.join(repository, catalogPath), "utf-8");
  return { commitCatalog, git, readCatalogText, runGit };
};

const rebaseFeatureOntoMain = (context, { base, feature, main }) => {
  const repository = createRepository(context);
  const { commitCatalog, git, runGit } = repository;
  commitCatalog(base, "Base");
  git("switch", "--quiet", "--create", "feature");
  commitCatalog(feature, "Feature");
  git("switch", "--quiet", "main");
  commitCatalog(main, "Main");
  return { ...repository, result: runGit(["rebase", "main", "feature"]) };
};

const channel = (purpose) => ({ id: "channel", purpose });
const newPrimitive = { id: "new-primitive", purpose: ["Does a new job."] };

test("a rebase with an item that both sides edited leaves both sides and markers", (context) => {
  const { git, readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [channel(["Sends messages.", "Retries a send."])],
    feature: [
      channel(["Sends messages.", "Retries a send twice."]),
      newPrimitive,
    ],
    main: [channel(["Sends messages.", "Retries a send once."])],
  });

  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    /Catalog merge conflict: Both sides changed purpose of channel, and one side removed or edited these items: "Retries a send."/u
  );
  assert.match(
    git("status", "--porcelain"),
    /^UU docs\/primitives\/catalog\.json$/mu
  );
  const text = readCatalogText();
  assert.match(text, /^<{7} ours$/mu);
  assert.match(text, /^={7}$/mu);
  assert.match(text, /^>{7} theirs$/mu);
  assert.ok(text.includes("Retries a send once."));
  assert.ok(text.includes("Retries a send twice."));
  assert.ok(text.includes("new-primitive"));
});

test("a rebase with items that both sides added merges with no conflict", (context) => {
  const { readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [channel(["Sends messages."])],
    feature: [channel(["Sends messages.", "Retries a send."]), newPrimitive],
    main: [channel(["Sends messages.", "Logs a send."])],
  });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(readCatalogText()).primitives, [
    channel(["Sends messages.", "Retries a send.", "Logs a send."]),
    newPrimitive,
  ]);
});

test("a rebase onto a removed primitive that the branch changed leaves both sides and markers", (context) => {
  const otherPrimitive = {
    id: "other",
    purpose: ["Reads.", "Writes.", "Sorts.", "Counts."],
  };
  const { readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [channel(["Sends messages."]), otherPrimitive],
    feature: [otherPrimitive, channel(["Sends messages.", "Retries a send."])],
    main: [otherPrimitive],
  });

  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    /Catalog merge conflict: Both sides changed channel, which one side removed/u
  );
  const [ours, theirs] = readCatalogText()
    .split(/^<{7} ours\n|^={7}\n|^>{7} theirs\n/mu)
    .filter((side) => side.length > 0)
    .map((side) => JSON.parse(side).primitives);
  assert.deepEqual(ours, [otherPrimitive]);
  assert.deepEqual(theirs, [
    otherPrimitive,
    channel(["Sends messages.", "Retries a send."]),
  ]);
});
