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
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const driverPath = fileURLToPath(new URL("merge-catalog.mjs", import.meta.url));
const catalogPath = "docs/primitives/catalog.json";
const repositories = [];

after(() => {
  for (const repository of repositories) {
    rmSync(repository, { force: true, recursive: true });
  }
});

const createRepository = () => {
  const repository = mkdtempSync(nodePath.join(tmpdir(), "merge-catalog-"));
  repositories.push(repository);
  const git = (...gitArguments) =>
    execFileSync("git", gitArguments, { cwd: repository, encoding: "utf-8" });
  git("init", "--quiet", "--initial-branch=main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("config", "merge.catalog.driver", `node ${driverPath} %O %A %B`);
  writeFileSync(
    nodePath.join(repository, ".gitattributes"),
    `${catalogPath} merge=catalog\n`
  );
  mkdirSync(nodePath.join(repository, "docs/primitives"), { recursive: true });
  const writeCatalog = (primitives) =>
    writeFileSync(
      nodePath.join(repository, catalogPath),
      `${JSON.stringify({ primitives }, null, 2)}\n`
    );
  const commitCatalog = (primitives, message) => {
    writeCatalog(primitives);
    git("add", "--all");
    git("commit", "--quiet", `--message=${message}`);
  };
  const rebase = (branch, onto) =>
    spawnSync("git", ["rebase", onto, branch], {
      cwd: repository,
      encoding: "utf-8",
    });
  const readCatalogText = () =>
    readFileSync(nodePath.join(repository, catalogPath), "utf-8");
  return { commitCatalog, git, readCatalogText, rebase };
};

const channel = (purpose) => ({ id: "channel", purpose });
const newPrimitive = { id: "new-primitive", purpose: ["Does a new job."] };

test("a rebase with an item that both sides edited leaves both sides and markers", () => {
  const { commitCatalog, git, readCatalogText, rebase } = createRepository();
  commitCatalog([channel(["Sends messages.", "Retries a send."])], "Base");
  git("switch", "--quiet", "--create", "feature");
  commitCatalog(
    [channel(["Sends messages.", "Retries a send twice."]), newPrimitive],
    "Feature edits an item and adds a primitive"
  );
  git("switch", "--quiet", "main");
  commitCatalog(
    [channel(["Sends messages.", "Retries a send once."])],
    "Main edits the same item"
  );

  const result = rebase("feature", "main");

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

test("a rebase with items that both sides added merges with no conflict", () => {
  const { commitCatalog, git, readCatalogText, rebase } = createRepository();
  commitCatalog([channel(["Sends messages."])], "Base");
  git("switch", "--quiet", "--create", "feature");
  commitCatalog(
    [channel(["Sends messages.", "Retries a send."]), newPrimitive],
    "Feature adds an item and a primitive"
  );
  git("switch", "--quiet", "main");
  commitCatalog(
    [channel(["Sends messages.", "Logs a send."])],
    "Main adds an item"
  );

  const result = rebase("feature", "main");

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(readCatalogText()).primitives, [
    channel(["Sends messages.", "Retries a send.", "Logs a send."]),
    newPrimitive,
  ]);
});
