import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../", import.meta.url));
const catalogPath = "docs/primitives/catalog.json";

const conflictMark = Symbol("conflict");

const conflict = ({ ours, theirs, reason }) => ({
  [conflictMark]: true,
  ours,
  reason,
  theirs,
});

const isConflict = (value) => value?.[conflictMark] === true;

const sameJson = (left, right) =>
  JSON.stringify(left) === JSON.stringify(right);

const mergeValue = ({ base, ours, theirs }, where) => {
  if (sameJson(ours, theirs) || sameJson(theirs, base)) {
    return ours;
  }
  if (sameJson(ours, base)) {
    return theirs;
  }
  return conflict({ ours, theirs, reason: `Both sides changed ${where}` });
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
    return conflict({
      ours,
      theirs,
      reason: `Both sides changed ${where}, and one side removed or edited these items: ${quotedItems.join(", ")}`,
    });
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

const conflictsIn = (catalog) =>
  catalog.primitives.flatMap((primitive) =>
    isConflict(primitive)
      ? [primitive]
      : Object.values(primitive).filter(isConflict)
  );

const conflictPlaceholder = (index) => `@@catalog-conflict-${index}`;

const conflictPlaceholderLine =
  /^(?<indent> *)(?<key>"[^"\n]+": )?"@@catalog-conflict-(?<index>\d+)"(?<comma>,?)\n/gmu;

const formatCatalog = (catalog, conflicts) =>
  execFileSync("node_modules/.bin/oxfmt", [`--stdin-filepath=${catalogPath}`], {
    cwd: repository,
    encoding: "utf-8",
    input: JSON.stringify(
      catalog,
      (_key, value) =>
        isConflict(value)
          ? conflictPlaceholder(conflicts.indexOf(value))
          : value,
      2
    ),
  });

const renderSide = ({ indent, key = "", value, comma }) => {
  if (value === undefined) {
    return "";
  }
  const json = JSON.stringify(value, null, 2).replaceAll("\n", `\n${indent}`);
  return `${indent}${key}${json}${comma}\n`;
};

const renderConflictMarkers = (formattedCatalog, conflicts) => {
  const rendered = formattedCatalog.replaceAll(
    conflictPlaceholderLine,
    (_line, ...captures) => {
      const { indent, key, index, comma } = captures.at(-1);
      const { ours, theirs } = conflicts[Number(index)];
      return [
        "<<<<<<< ours\n",
        renderSide({ indent, key, value: ours, comma }),
        "=======\n",
        renderSide({ indent, key, value: theirs, comma }),
        ">>>>>>> theirs\n",
      ].join("");
    }
  );
  assert.ok(
    !rendered.includes(conflictPlaceholder("")),
    "A conflict is not on a line of its own"
  );
  return rendered;
};

const readText = (path) => readFileSync(path, "utf-8");

const withFinalNewline = (text) => (text.endsWith("\n") ? text : `${text}\n`);

const wholeFileConflict = ({ oursPath, theirsPath }) =>
  [
    "<<<<<<< ours\n",
    withFinalNewline(readText(oursPath)),
    "=======\n",
    withFinalNewline(readText(theirsPath)),
    ">>>>>>> theirs\n",
  ].join("");

const reportConflict = (reason) => {
  process.stderr.write(`Catalog merge conflict: ${reason}\n`);
  process.exitCode = 1;
};

const mergeCatalogFiles = ({ basePath, oursPath, theirsPath }) => {
  const merged = mergeCatalogs({
    base: JSON.parse(readText(basePath)),
    ours: JSON.parse(readText(oursPath)),
    theirs: JSON.parse(readText(theirsPath)),
  });
  const conflicts = conflictsIn(merged);
  const formatted = formatCatalog(merged, conflicts);
  writeFileSync(oursPath, renderConflictMarkers(formatted, conflicts));
  for (const { reason } of conflicts) {
    reportConflict(reason);
  }
};

const runAsGitMergeDriver = (files) => {
  try {
    mergeCatalogFiles(files);
  } catch (error) {
    writeFileSync(files.oursPath, wholeFileConflict(files));
    reportConflict(
      `The catalog merge failed, so the file holds both sides: ${error}`
    );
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
