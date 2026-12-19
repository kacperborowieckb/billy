import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

const catalogPath = "docs/primitives/catalog.json";

const conflictMark = Symbol("conflict");

const conflict = ({ ours, theirs, reason = "" }) => ({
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

const loadFormatter = async () => {
  const [{ format }, { default: formatConfig }] = await Promise.all([
    import("oxfmt"),
    import("../oxfmt.config.mts"),
  ]);
  return { format, formatConfig };
};

const formatJson = async (value) => {
  const { format, formatConfig } = await loadFormatter();
  const { code, errors } = await format(
    catalogPath,
    JSON.stringify(value, null, 2),
    formatConfig
  );
  if (errors.length > 0) {
    throw new Error(errors.map(({ message }) => message).join("\n"));
  }
  return code;
};

const resolveSide = (value, side) => {
  if (isConflict(value)) {
    return value[side];
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => resolveSide(item, side))
      .filter((item) => item !== undefined);
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .map(([key, item]) => [key, resolveSide(item, side)])
        .filter(([, item]) => item !== undefined)
    );
  }
  return value;
};

const liftAllConflictContainers = (value) => {
  if (isConflict(value) || !(Array.isArray(value) || isPlainObject(value))) {
    return value;
  }
  const lifted = Array.isArray(value)
    ? value.map(liftAllConflictContainers)
    : Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          liftAllConflictContainers(item),
        ])
      );
  const items = Object.values(lifted).filter((item) => item !== undefined);
  return items.length > 0 && items.every(isConflict)
    ? conflict({
        ours: resolveSide(lifted, "ours"),
        theirs: resolveSide(lifted, "theirs"),
      })
    : lifted;
};

const conflictBlock = (oursText, theirsText) =>
  `<<<<<<< ours\n${oursText}=======\n${theirsText}>>>>>>> theirs\n`;

const indentAt = (depth) => "  ".repeat(depth);

const entriesOf = (value) =>
  (Array.isArray(value)
    ? value.map((item) => ({ value: item }))
    : Object.entries(value).map(([key, item]) => ({ key, value: item }))
  ).filter((entry) => entry.value !== undefined);

const entryInContainer = ({ key, value }, followed) => {
  if (key === undefined) {
    return followed ? [value, 0] : [value];
  }
  return followed ? { [key]: value, [`${key} next`]: 0 } : { [key]: value };
};

const nestedToDepth = (container, depth) =>
  depth <= 1 ? container : nestedToDepth({ "": container }, depth - 1);

const formatEntry = async (entry, { depth, followed }) => {
  const text = await formatJson(
    nestedToDepth(entryInContainer(entry, followed), depth)
  );
  const lines = text.split("\n");
  const linesAfterEntry = depth + (followed ? 1 : 0) + 1;
  return `${lines.slice(depth, -linesAfterEntry).join("\n")}\n`;
};

const groupConflictsTogether = (entries) => {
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

const segmentsOf = (entries) => {
  const segments = groupConflictsTogether(entries);
  if (segments.length < 2) {
    return segments;
  }
  const [beforeLast, last] = segments.slice(-2);
  if (!(last.conflicts && beforeLast.fixed)) {
    return segments;
  }
  return [
    ...segments.slice(0, -2),
    { conflicts: last.conflicts, leadingFixed: beforeLast.fixed },
  ];
};

const renderEntries = async (entries, { depth, followedAtEnd }) => {
  const texts = await Promise.all(
    entries.map((entry, index) =>
      renderEntry(entry, {
        depth,
        followed: index < entries.length - 1 || followedAtEnd,
      })
    )
  );
  return texts.join("");
};

const keptSide = (conflicts, side) =>
  conflicts
    .map(({ key, value }) => ({ key, value: value[side] }))
    .filter((entry) => entry.value !== undefined);

const renderConflictSide = async (conflicts, side, layout) => {
  const kept = keptSide(conflicts, side);
  const keptText = await renderEntries(kept, layout);
  if (layout.lineBefore === undefined) {
    return keptText;
  }
  return `${layout.lineBefore}${kept.length > 0 ? "," : ""}\n${keptText}`;
};

const splitLastLine = (text) => {
  const lines = text.slice(0, -1).split("\n");
  return {
    head: lines
      .slice(0, -1)
      .map((line) => `${line}\n`)
      .join(""),
    lastLine: lines.at(-1),
  };
};

const renderConflictSegment = async ({ conflicts, leadingFixed }, layout) => {
  const { head, lastLine } = leadingFixed
    ? splitLastLine(
        await renderEntry(leadingFixed, {
          depth: layout.depth,
          followed: false,
        })
      )
    : { head: "", lastLine: undefined };
  const sideLayout = { ...layout, lineBefore: lastLine };
  return `${head}${conflictBlock(
    await renderConflictSide(conflicts, "ours", sideLayout),
    await renderConflictSide(conflicts, "theirs", sideLayout)
  )}`;
};

const renderSegment = (segment, layout) =>
  segment.fixed
    ? renderEntry(segment.fixed, {
        depth: layout.depth,
        followed: layout.followedAtEnd,
      })
    : renderConflictSegment(segment, layout);

const renderContainer = async (value, depth) => {
  const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
  const segments = segmentsOf(entriesOf(value));
  const texts = await Promise.all(
    segments.map((segment, index) =>
      renderSegment(segment, {
        depth: depth + 1,
        followedAtEnd: index < segments.length - 1,
      })
    )
  );
  return `${open}\n${texts.join("")}${indentAt(depth)}${close}`;
};

const renderEntry = async (entry, { depth, followed }) => {
  if (conflictsIn(entry.value).length === 0) {
    return formatEntry(entry, { depth, followed });
  }
  const keyText =
    entry.key === undefined ? "" : `${JSON.stringify(entry.key)}: `;
  const valueText = await renderContainer(entry.value, depth);
  return `${indentAt(depth)}${keyText}${valueText}${followed ? "," : ""}\n`;
};

const renderWithConflicts = async (catalog) => {
  const lifted = liftAllConflictContainers(catalog);
  if (isConflict(lifted)) {
    return conflictBlock(
      await formatJson(lifted.ours),
      await formatJson(lifted.theirs)
    );
  }
  return `${await renderContainer(lifted, 0)}\n`;
};

const readText = (path) => readFileSync(path, "utf-8");

const withFinalNewline = (text) => (text.endsWith("\n") ? text : `${text}\n`);

const wholeFileConflict = ({ ours, theirs }) =>
  conflictBlock(withFinalNewline(ours), withFinalNewline(theirs));

const reportConflict = (reason) => {
  process.stderr.write(`Catalog merge conflict: ${reason}\n`);
  process.exitCode = 1;
};

const mergeCatalogTexts = async ({ base, ours, theirs }) => {
  const merged = mergeCatalogs({
    base: JSON.parse(base),
    ours: JSON.parse(ours),
    theirs: JSON.parse(theirs),
  });
  const conflicts = conflictsIn(merged);
  const text =
    conflicts.length === 0
      ? await formatJson(merged)
      : await renderWithConflicts(merged);
  return { conflicts, text };
};

const runAsGitMergeDriver = async ({ basePath, oursPath, theirsPath }) => {
  const texts = {
    base: readText(basePath),
    ours: readText(oursPath),
    theirs: readText(theirsPath),
  };
  try {
    const { conflicts, text } = await mergeCatalogTexts(texts);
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
  await runAsGitMergeDriver({ basePath, oursPath, theirsPath });
}
