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

import { format } from "oxfmt";

import formatConfig from "../oxfmt.config.mts";

const driverPath = fileURLToPath(new URL("merge-catalog.mjs", import.meta.url));
const catalogPath = "docs/primitives/catalog.json";

const isolatedGitEnvironment = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))
  ),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_ATTR_NOSYSTEM: "1",
  CATALOG_MERGE_DRIVER: driverPath,
  CATALOG_MERGE_NODE: process.execPath,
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
  git("config", "core.excludesFile", "/dev/null");
  git("config", "core.attributesFile", "/dev/null");
  git(
    "config",
    "merge.catalog.driver",
    '"$CATALOG_MERGE_NODE" "$CATALOG_MERGE_DRIVER" %O %A %B'
  );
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

const conflictBlockCount = (text) => text.match(/^<{7} ours$/gmu)?.length ?? 0;

const keepSides = (text, sides) => {
  let blockIndex = 0;
  return text.replaceAll(
    /^<{7} ours\n(?<ours>[^]*?)^={7}\n(?<theirs>[^]*?)^>{7} theirs\n/gmu,
    (...captures) => {
      const side = sides[blockIndex];
      blockIndex += 1;
      return captures.at(-1)[side];
    }
  );
};

const keepSide = (text, side) =>
  keepSides(
    text,
    Array.from({ length: conflictBlockCount(text) }, () => side)
  );

const everySideChoice = (blockCount) =>
  Array.from({ length: 2 ** blockCount }, (_, choice) =>
    Array.from({ length: blockCount }, (_unused, block) =>
      Math.floor(choice / 2 ** block) % 2 === 0 ? "ours" : "theirs"
    )
  );

const assertResolutionIsFormatted = async (text, sides) => {
  const resolution = keepSides(text, sides);
  const choice = sides.join(", ");
  assert.doesNotThrow(
    () => JSON.parse(resolution),
    `Resolution ${choice} is not valid JSON`
  );
  const { code } = await format(catalogPath, resolution, formatConfig);
  assert.equal(resolution, code, `Resolution ${choice} needs a format fix`);
};

const assertEveryResolutionIsFormatted = (text) =>
  Promise.all(
    everySideChoice(conflictBlockCount(text)).map((sides) =>
      assertResolutionIsFormatted(text, sides)
    )
  );

const channel = (purpose) => ({ id: "channel", purpose });
const newPrimitive = { id: "new-primitive", purpose: ["Does a new job."] };
const shared = { id: "shared", purpose: ["Stays."] };
const first = (purpose) => ({ id: "first", purpose });
const last = (purpose) => ({ id: "last", purpose });
const other = (firstItem) => ({
  id: "other",
  purpose: [firstItem, "Writes.", "Sorts.", "Counts."],
});

test("a rebase with an item that both sides edited marks only that field and keeps the new primitive", async (context) => {
  const feature = [
    channel(["Sends messages.", "Retries a send twice."]),
    newPrimitive,
  ];
  const main = [channel(["Sends messages.", "Retries a send once."])];
  const { git, readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [channel(["Sends messages.", "Retries a send."])],
    feature,
    main,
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
  assert.equal(conflictBlockCount(text), 1);
  await assertEveryResolutionIsFormatted(text);
  assert.deepEqual(JSON.parse(keepSide(text, "theirs")).primitives, feature);
  assert.deepEqual(JSON.parse(keepSide(text, "ours")).primitives, [
    ...main,
    newPrimitive,
  ]);
});

test("a rebase with several catalog conflicts marks each of them", async (context) => {
  const main = [other("Reads files.")];
  const feature = [
    other("Reads rows."),
    channel(["Sends messages.", "Retries a send."]),
  ];
  const { readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [channel(["Sends messages."]), other("Reads.")],
    feature,
    main,
  });

  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    /Catalog merge conflict: Both sides changed purpose of other, and one side removed or edited these items: "Reads."/u
  );
  assert.match(
    result.stderr,
    /Catalog merge conflict: Both sides changed channel, which one side removed/u
  );
  const text = readCatalogText();
  assert.equal(conflictBlockCount(text), 2);
  await assertEveryResolutionIsFormatted(text);
  assert.deepEqual(JSON.parse(keepSide(text, "ours")).primitives, main);
  assert.deepEqual(JSON.parse(keepSide(text, "theirs")).primitives, feature);
  await assertEveryResolutionIsFormatted(text);
});

test("a rebase onto the removal of the only primitive, which the branch changed, marks that primitive", async (context) => {
  const feature = [channel(["Sends messages.", "Retries a send."])];
  const { readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [channel(["Sends messages."])],
    feature,
    main: [],
  });

  assert.match(
    result.stderr,
    /Catalog merge conflict: Both sides changed channel, which one side removed/u
  );
  const text = readCatalogText();
  assert.equal(conflictBlockCount(text), 1);
  await assertEveryResolutionIsFormatted(text);
  assert.deepEqual(JSON.parse(keepSide(text, "ours")).primitives, []);
  assert.deepEqual(JSON.parse(keepSide(text, "theirs")).primitives, feature);
});

test("a rebase with conflicts next to each other gives valid JSON for every choice of sides", async (context) => {
  const { readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [shared, first(["One."]), last(["One."])],
    feature: [shared, last(["One.", "Two."])],
    main: [shared, first(["One.", "Two."])],
  });

  assert.notEqual(result.status, 0);
  const text = readCatalogText();
  assert.equal(conflictBlockCount(text), 1);
  await assertEveryResolutionIsFormatted(text);
});

test("a rebase with conflicts on both sides of a fixed primitive gives valid JSON for every choice of sides", async (context) => {
  const { readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [first(["One."]), shared, last(["One."])],
    feature: [shared, last(["One.", "Two."])],
    main: [first(["One.", "Two."]), shared],
  });

  assert.notEqual(result.status, 0);
  const text = readCatalogText();
  assert.equal(conflictBlockCount(text), 2);
  await assertEveryResolutionIsFormatted(text);
});

test("a rebase with a conflict among catalog-shaped primitives gives text in the repository format for every choice of sides", async (context) => {
  const longSentence =
    "Sends each message through the channel that the Owner picked, and retries a failed send.";
  const channelWith = (lastSentence) => ({
    id: "channel",
    purpose: [longSentence, lastSentence],
    roots: ["apps/agent/src/channel"],
    docs: [],
  });
  const storage = {
    id: "storage",
    purpose: ["Keeps files."],
    roots: [
      "apps/agent/src/storage/files.ts",
      "apps/agent/src/storage/buckets.ts",
    ],
    docs: ["docs/areas/storage.md"],
  };
  const feature = [storage, channelWith("Logs each send.")];
  const main = [storage, channelWith("Counts each send.")];
  const { readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [storage, channelWith("Sends once.")],
    feature,
    main,
  });

  assert.notEqual(result.status, 0);
  const text = readCatalogText();
  assert.equal(conflictBlockCount(text), 1);
  await assertEveryResolutionIsFormatted(text);
  assert.deepEqual(JSON.parse(keepSide(text, "ours")).primitives, main);
  assert.deepEqual(JSON.parse(keepSide(text, "theirs")).primitives, feature);
});

test("a rebase with a repeated item in a list that both sides changed marks that list", async (context) => {
  const feature = [channel(["Sends messages.", "Logs.", "Logs."])];
  const { readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [channel(["Sends messages.", "Logs.", "Sends messages."])],
    feature,
    main: [channel(["Sends messages.", "Logs.", "Retries."])],
  });

  assert.match(
    result.stderr,
    /Catalog merge conflict: Both sides changed purpose of channel, and repeats these items: "Sends messages."/u
  );
  const text = readCatalogText();
  assert.equal(conflictBlockCount(text), 1);
  await assertEveryResolutionIsFormatted(text);
  assert.deepEqual(JSON.parse(keepSide(text, "theirs")).primitives, feature);
});

test("a rebase with a list that one side reordered and the other side extended marks that list", async (context) => {
  const feature = [channel(["Logs.", "Sends messages."])];
  const { readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [channel(["Sends messages.", "Logs."])],
    feature,
    main: [channel(["Sends messages.", "Logs.", "Retries."])],
  });

  assert.match(
    result.stderr,
    /Catalog merge conflict: Both sides changed purpose of channel, and one side moved these items: "Logs."/u
  );
  const text = readCatalogText();
  assert.equal(conflictBlockCount(text), 1);
  await assertEveryResolutionIsFormatted(text);
  assert.deepEqual(JSON.parse(keepSide(text, "theirs")).primitives, feature);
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

test("a rebase keeps an added item at the start of a list where its side put it", (context) => {
  const { readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [channel(["Sends messages."])],
    feature: [channel(["Queues a send.", "Sends messages."])],
    main: [channel(["Sends messages.", "Logs a send."])],
  });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(readCatalogText()).primitives, [
    channel(["Queues a send.", "Sends messages.", "Logs a send."]),
  ]);
});

test("a rebase with an item that both sides added at different positions marks that list", async (context) => {
  const feature = [channel(["Sends messages.", "Retries.", "Logs."])];
  const main = [channel(["Sends messages.", "Logs.", "Retries."])];
  const { readCatalogText, result } = rebaseFeatureOntoMain(context, {
    base: [channel(["Sends messages.", "Logs."])],
    feature,
    main,
  });

  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    /Catalog merge conflict: Both sides changed purpose of channel, and the sides added these items at different positions: "Retries."/u
  );
  const text = readCatalogText();
  assert.equal(conflictBlockCount(text), 1);
  await assertEveryResolutionIsFormatted(text);
  assert.deepEqual(JSON.parse(keepSide(text, "ours")).primitives, main);
  assert.deepEqual(JSON.parse(keepSide(text, "theirs")).primitives, feature);
});

test("a driver failure leaves both whole files between markers", (context) => {
  const folder = mkdtempSync(nodePath.join(tmpdir(), "merge-catalog-"));
  context.after(() => rmSync(folder, { force: true, recursive: true }));
  const [basePath, oursPath, theirsPath] = ["base", "ours", "theirs"].map(
    (name) => nodePath.join(folder, `${name}.json`)
  );
  writeFileSync(basePath, '{ "primitives": [] }');
  writeFileSync(oursPath, '{ "primitives": [');
  writeFileSync(theirsPath, '{ "primitives": [] }');

  const result = spawnSync(
    process.execPath,
    [driverPath, basePath, oursPath, theirsPath],
    { encoding: "utf-8" }
  );

  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /Catalog merge conflict: The catalog merge failed, so the file holds both sides: SyntaxError/u
  );
  assert.equal(
    readFileSync(oursPath, "utf-8"),
    '<<<<<<< ours\n{ "primitives": [\n=======\n{ "primitives": [] }\n>>>>>>> theirs\n'
  );
});
