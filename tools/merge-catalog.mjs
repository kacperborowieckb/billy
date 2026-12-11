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

const quoted = (items) =>
  [...new Set(items)].map((item) => JSON.stringify(item)).join(", ");

const repeatedItems = (list) =>
  list.filter((item, index) => list.indexOf(item) !== index);

const movedItems = (side, base) => {
  const keptBaseItems = side.filter((item) => base.includes(item));
  return keptBaseItems.filter((item, index) => base[index] !== item);
};

const itemsAlsoIn = (side, otherSide) =>
  side.filter((item) => otherSide.includes(item));

const differentlyPlacedAdditions = ({ base, ours, theirs }) => {
  const inOursOrder = itemsAlsoIn(ours, theirs);
  const inTheirsOrder = itemsAlsoIn(theirs, ours);
  return inOursOrder.filter(
    (item, index) => inTheirsOrder[index] !== item && !base.includes(item)
  );
};

const listConflictReason = ({ base, ours, theirs }) => {
  const repeated = [base, ours, theirs].flatMap(repeatedItems);
  if (repeated.length > 0) {
    return `repeats these items: ${quoted(repeated)}`;
  }
  const changed = base.filter(
    (item) => !(ours.includes(item) && theirs.includes(item))
  );
  if (changed.length > 0) {
    return `one side removed or edited these items: ${quoted(changed)}`;
  }
  const moved = [...movedItems(ours, base), ...movedItems(theirs, base)];
  if (moved.length > 0) {
    return `one side moved these items: ${quoted(moved)}`;
  }
  const placedApart = differentlyPlacedAdditions({ base, ours, theirs });
  if (placedApart.length > 0) {
    return `the sides added these items at different positions: ${quoted(placedApart)}`;
  }
};

const gapsAround = (list, anchors) => {
  const ends = [...anchors.map((anchor) => list.indexOf(anchor)), list.length];
  return ends.map((end, index) =>
    list.slice(index === 0 ? 0 : ends[index - 1] + 1, end)
  );
};

const interleaveAdditions = ({ ours, theirs }) => {
  const anchors = itemsAlsoIn(ours, theirs);
  const oursGaps = gapsAround(ours, anchors);
  return gapsAround(theirs, anchors).flatMap((theirsGap, index) => [
    ...theirsGap,
    ...oursGaps[index],
    ...anchors.slice(index, index + 1),
  ]);
};

const mergeList = (versions, where) => {
  const { ours, theirs } = versions;
  const agreedValue = mergeValue(versions, where);
  if (!isConflict(agreedValue)) {
    return agreedValue;
  }
  const reason = listConflictReason(versions);
  if (reason !== undefined) {
    return conflict({
      ours,
      theirs,
      reason: `Both sides changed ${where}, and ${reason}`,
    });
  }
  return interleaveAdditions(versions);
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

const isPlainObject = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const conflictsIn = (value) => {
  if (isConflict(value)) {
    return [value];
  }
  if (Array.isArray(value) || isPlainObject(value)) {
    return Object.values(value).flatMap(conflictsIn);
  }
  return [];
};

const formatCatalog = (catalog) =>
  execFileSync("node_modules/.bin/oxfmt", [`--stdin-filepath=${catalogPath}`], {
    cwd: repository,
    encoding: "utf-8",
    input: JSON.stringify(catalog, null, 2),
  });

const conflictBlock = (oursText, theirsText) =>
  `<<<<<<< ours\n${oursText}=======\n${theirsText}>>>>>>> theirs\n`;

const entriesOf = (value) =>
  Array.isArray(value)
    ? value.map((item) => ({ key: "", value: item }))
    : Object.entries(value).map(([key, item]) => ({
        key: `${JSON.stringify(key)}: `,
        value: item,
      }));

const segmentsOf = (entries) => {
  const segments = [];
  for (const entry of entries) {
    const previous = segments.at(-1);
    if (!isConflict(entry.value)) {
      segments.push({ fixed: entry });
    } else if (previous?.conflicts) {
      previous.conflicts.push(entry);
    } else {
      segments.push({ conflicts: [entry] });
    }
  }
  return segments;
};

const renderEntry = ({ key, value }, { indent, separator, renderValue }) =>
  `${indent}${key}${renderValue(value, indent)}${separator}\n`;

const renderConflictSide = (conflicts, side, layout) => {
  const { indent, hasFixedBefore, hasFixedAfter, renderValue } = layout;
  const kept = conflicts
    .map(({ key, value }) => ({ key, value: value[side] }))
    .filter((entry) => entry.value !== undefined);
  if (kept.length === 0) {
    return "";
  }
  const leadingSeparator =
    hasFixedBefore && !hasFixedAfter ? `${indent},\n` : "";
  const renderedEntries = kept.map((entry, index) =>
    renderEntry(entry, {
      indent,
      renderValue,
      separator: index < kept.length - 1 || hasFixedAfter ? "," : "",
    })
  );
  return `${leadingSeparator}${renderedEntries.join("")}`;
};

const renderSegment = (segments, index, { indent, renderValue }) => {
  const segment = segments[index];
  const hasFixedBefore = segments.slice(0, index).some((other) => other.fixed);
  const hasFixedAfter = segments.slice(index + 1).some((other) => other.fixed);
  if (segment.fixed) {
    return renderEntry(segment.fixed, {
      indent,
      renderValue,
      separator: hasFixedAfter ? "," : "",
    });
  }
  const layout = { hasFixedAfter, hasFixedBefore, indent, renderValue };
  return conflictBlock(
    renderConflictSide(segment.conflicts, "ours", layout),
    renderConflictSide(segment.conflicts, "theirs", layout)
  );
};

const renderJsonWithConflicts = (value, indent) => {
  if (!(Array.isArray(value) || isPlainObject(value))) {
    return JSON.stringify(value);
  }
  const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
  const entries = entriesOf(value).filter((entry) => entry.value !== undefined);
  if (entries.length === 0) {
    return `${open}${close}`;
  }
  const segments = segmentsOf(entries);
  const lines = segments.map((_segment, index) =>
    renderSegment(segments, index, {
      indent: `${indent}  `,
      renderValue: renderJsonWithConflicts,
    })
  );
  return `${open}\n${lines.join("")}${indent}${close}`;
};

const readText = (path) => readFileSync(path, "utf-8");

const withFinalNewline = (text) => (text.endsWith("\n") ? text : `${text}\n`);

const wholeFileConflict = ({ ours, theirs }) =>
  conflictBlock(withFinalNewline(ours), withFinalNewline(theirs));

const reportConflict = (reason) => {
  process.stderr.write(`Catalog merge conflict: ${reason}\n`);
  process.exitCode = 1;
};

const mergeCatalogTexts = ({ base, ours, theirs }) => {
  const merged = mergeCatalogs({
    base: JSON.parse(base),
    ours: JSON.parse(ours),
    theirs: JSON.parse(theirs),
  });
  const conflicts = conflictsIn(merged);
  const text =
    conflicts.length === 0
      ? formatCatalog(merged)
      : `${renderJsonWithConflicts(merged, "")}\n`;
  return { conflicts, text };
};

const runAsGitMergeDriver = ({ basePath, oursPath, theirsPath }) => {
  const texts = {
    base: readText(basePath),
    ours: readText(oursPath),
    theirs: readText(theirsPath),
  };
  try {
    const { conflicts, text } = mergeCatalogTexts(texts);
    writeFileSync(oursPath, text);
    for (const { reason } of conflicts) {
      reportConflict(reason);
    }
  } catch (error) {
    writeFileSync(oursPath, wholeFileConflict(texts));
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
