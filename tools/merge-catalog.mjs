import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../", import.meta.url));
const catalogPath = "docs/primitives/catalog.json";

class MergeConflictError extends Error {
  name = "MergeConflictError";
}

const sameJson = (left, right) =>
  JSON.stringify(left) === JSON.stringify(right);

const mergeValue = ({ base, ours, theirs }, where) => {
  if (sameJson(ours, theirs) || sameJson(theirs, base)) {
    return ours;
  }
  if (sameJson(ours, base)) {
    return theirs;
  }
  throw new MergeConflictError(`Both sides changed ${where}`);
};

const insertAfterItsPredecessor = (merged, { item, theirs }) => {
  const predecessors = theirs.slice(0, theirs.indexOf(item)).toReversed();
  const anchor = predecessors.find((candidate) => merged.includes(candidate));
  if (anchor === undefined) {
    return [...merged, item];
  }
  const position = merged.indexOf(anchor) + 1;
  return [...merged.slice(0, position), item, ...merged.slice(position)];
};

const mergeList = (versions, where) => {
  const { base, ours, theirs } = versions;
  if (
    sameJson(ours, theirs) ||
    sameJson(theirs, base) ||
    sameJson(ours, base)
  ) {
    return mergeValue(versions, where);
  }
  const changedItems = base.filter(
    (item) => !(ours.includes(item) && theirs.includes(item))
  );
  if (changedItems.length > 0) {
    const quotedItems = changedItems.map((item) => JSON.stringify(item));
    throw new MergeConflictError(
      `Both sides changed ${where}, and one side removed or edited these items: ${quotedItems.join(", ")}`
    );
  }
  let merged = ours;
  const addedByTheirs = theirs.filter((item) => !ours.includes(item));
  for (const item of addedByTheirs) {
    merged = insertAfterItsPredecessor(merged, { item, theirs });
  }
  return merged;
};

const isStringList = (value) =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const mergeField = (versions, where) =>
  Object.values(versions).every(isStringList)
    ? mergeList(versions, where)
    : mergeValue(versions, where);

const mergePrimitive = (id, { base, ours, theirs }) => {
  const fields = [...new Set([...Object.keys(ours), ...Object.keys(theirs)])];
  return Object.fromEntries(
    fields.map((field) => [
      field,
      mergeField(
        {
          base: base[field] ?? (isStringList(ours[field]) ? [] : undefined),
          ours: ours[field],
          theirs: theirs[field],
        },
        `${field} of ${id}`
      ),
    ])
  );
};

const byId = (primitives) =>
  new Map(primitives.map((primitive) => [primitive.id, primitive]));

const mergePrimitives = ({ base, ours, theirs }) => {
  const baseById = byId(base);
  const oursById = byId(ours);
  const theirsById = byId(theirs);
  const ids = [...new Set([...oursById.keys(), ...theirsById.keys()])];
  return ids.flatMap((id) => {
    const versions = {
      base: baseById.get(id),
      ours: oursById.get(id),
      theirs: theirsById.get(id),
    };
    if (versions.ours === undefined || versions.theirs === undefined) {
      const survivor = mergeValue(versions, `${id}, which one side removed`);
      return survivor === undefined ? [] : [survivor];
    }
    return [mergePrimitive(id, { ...versions, base: versions.base ?? {} })];
  });
};

export const mergeCatalogs = ({ base, ours, theirs }) => ({
  ...ours,
  primitives: mergePrimitives({
    base: base.primitives,
    ours: ours.primitives,
    theirs: theirs.primitives,
  }),
});

const formatCatalog = (catalog) =>
  execFileSync("node_modules/.bin/oxfmt", [`--stdin-filepath=${catalogPath}`], {
    cwd: repository,
    encoding: "utf-8",
    input: JSON.stringify(catalog, null, 2),
  });

const readCatalog = (path) => JSON.parse(readFileSync(path, "utf-8"));

const mergeTextWithMarkers = ({ basePath, oursPath, theirsPath }) => {
  const textMerge = spawnSync(
    "git",
    [
      "merge-file",
      "--stdout",
      "-L",
      "ours",
      "-L",
      "base",
      "-L",
      "theirs",
      oursPath,
      basePath,
      theirsPath,
    ],
    { encoding: "utf-8" }
  );
  const gitMergeFileFailed = 255;
  if (textMerge.error || textMerge.status === gitMergeFileFailed) {
    throw textMerge.error ?? new Error(textMerge.stderr);
  }
  return { hasMarkers: textMerge.status > 0, text: textMerge.stdout };
};

const wholeFileConflict = ({ oursPath, theirsPath }) =>
  [
    "<<<<<<< ours\n",
    readFileSync(oursPath, "utf-8"),
    "=======\n",
    readFileSync(theirsPath, "utf-8"),
    ">>>>>>> theirs\n",
  ].join("");

const writeConflictWithBothSides = (files) => {
  const textMerge = mergeTextWithMarkers(files);
  writeFileSync(
    files.oursPath,
    textMerge.hasMarkers ? textMerge.text : wholeFileConflict(files)
  );
};

const runAsGitMergeDriver = (files) => {
  const { basePath, oursPath, theirsPath } = files;
  try {
    const merged = mergeCatalogs({
      base: readCatalog(basePath),
      ours: readCatalog(oursPath),
      theirs: readCatalog(theirsPath),
    });
    writeFileSync(oursPath, formatCatalog(merged));
  } catch (error) {
    const reason =
      error instanceof MergeConflictError
        ? error.message
        : `The catalog merge failed: ${error}`;
    process.stderr.write(`Catalog merge conflict: ${reason}\n`);
    writeConflictWithBothSides(files);
    process.exitCode = 1;
  }
};

if (process.argv[1] === import.meta.filename) {
  const [basePath, oursPath, theirsPath, ...extraArguments] =
    process.argv.slice(2);
  assert.ok(
    theirsPath && extraArguments.length === 0,
    "Usage: node tools/merge-catalog.mjs <base> <ours> <theirs>"
  );
  runAsGitMergeDriver({ basePath, oursPath, theirsPath });
}
