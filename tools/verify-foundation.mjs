import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";

const repository = realpathSync(fileURLToPath(new URL("../", import.meta.url)));

const readText = (path) =>
  readFileSync(nodePath.resolve(repository, path), "utf-8");

const readJson = (path) => JSON.parse(readText(path));

const requireText = (value, label) => {
  assert.ok(
    typeof value === "string" && value.trim().length > 0,
    `${label} must be nonempty text`
  );
};

const requirePath = (value) => {
  requireText(value, "Path");
  assert.ok(
    !nodePath.isAbsolute(value) && !value.split("/").includes(".."),
    `Use a repository-relative path: ${value}`
  );
  const resolved = nodePath.resolve(repository, value);
  assert.ok(existsSync(resolved), `Missing path: ${value}`);
  const location = nodePath.relative(repository, realpathSync(resolved));
  assert.ok(
    location !== ".." && !location.startsWith(`..${nodePath.sep}`),
    `Path escapes repository: ${value}`
  );
};

const requireUnique = (values, label) => {
  assert.equal(new Set(values).size, values.length, `Duplicate ${label}`);
};

const workspacePaths = ["apps", "packages"].flatMap((parent) =>
  readdirSync(nodePath.resolve(repository, parent), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${parent}/${entry.name}`)
    .filter((path) =>
      existsSync(nodePath.resolve(repository, path, "package.json"))
    )
);

const { primitives } = readJson("docs/primitives/catalog.json");
assert.ok(Array.isArray(primitives), "Catalog must contain a primitives array");
requireUnique(
  primitives.map((primitive) => primitive.id),
  "primitive IDs"
);

const isAreaDoc = (path) =>
  /^docs\/areas\/[a-z0-9-]+\.md$/u.test(path) &&
  path !== "docs/areas/README.md";

const isDecisionRecord = (path) =>
  /^docs\/decisions\/\d{4}-[a-z0-9-]+\.md$/u.test(path);

const requireCurrentDoc = (path) => {
  requirePath(path);
  assert.ok(
    isAreaDoc(path) || isDecisionRecord(path),
    `A primitive doc must be an area doc or a live decision record: ${path}`
  );
  if (isDecisionRecord(path)) {
    assert.match(
      readFileSync(nodePath.resolve(repository, path), "utf-8"),
      /^Status: accepted\s*$/mu,
      `Decision must be current and accepted: ${path}`
    );
  }
};

for (const primitive of primitives) {
  requireText(primitive.id, "Primitive ID");
  assert.ok(
    Array.isArray(primitive.purpose) && primitive.purpose.length > 0,
    `${primitive.id} purpose must be a list of sentences`
  );
  for (const sentence of primitive.purpose) {
    requireText(sentence, `${primitive.id} purpose sentence`);
  }
  assert.ok(
    Array.isArray(primitive.roots) && primitive.roots.length > 0,
    `${primitive.id} needs code roots`
  );
  assert.ok(
    Array.isArray(primitive.docs),
    `${primitive.id} needs a docs array`
  );
  for (const path of primitive.roots) {
    requirePath(path);
    assert.ok(
      workspacePaths.some(
        (workspace) => path === workspace || path.startsWith(`${workspace}/`)
      ),
      `Code root must belong to a workspace: ${path}`
    );
  }
  for (const path of primitive.docs) {
    requireCurrentDoc(path);
  }
}

const decisionIndex = "docs/decisions/README.md";

const decisionIndexLines = readdirSync(
  nodePath.resolve(repository, "docs/decisions")
)
  .filter((file) => file.endsWith(".md") && file !== "README.md")
  .toSorted()
  .map((file, position, files) => {
    const number = file.match(/^(?<number>\d{4})-/u)?.groups?.number;
    assert.ok(number, `Decision file needs a four-digit number: ${file}`);
    assert.ok(
      !files[position - 1]?.startsWith(`${number}-`),
      `Duplicate decision number: ${number}`
    );
    const heading = readText(`docs/decisions/${file}`).match(
      /^# (?<heading>.+)$/mu
    )?.groups?.heading;
    assert.ok(
      heading?.startsWith(`${number}: `),
      `Decision heading must start with "# ${number}: ": ${file}`
    );
    return `- [${heading}](${file})`;
  });

const listedLines = readText(decisionIndex)
  .split("\n")
  .filter((line) => line.startsWith("- "));

for (const [position, indexLine] of decisionIndexLines.entries()) {
  assert.equal(
    listedLines[position],
    indexLine,
    `${decisionIndex} needs this line next, in number order: ${indexLine}`
  );
}
assert.equal(
  listedLines.length,
  decisionIndexLines.length,
  `${decisionIndex} lists more records than exist`
);

const recordNumbersIn = (folder) =>
  readdirSync(nodePath.resolve(repository, folder))
    .map((file) => file.match(/^(?<number>\d{4})-.+\.md$/u)?.groups?.number)
    .filter((number) => number !== undefined);

const archivedRecordNumbers = new Set(
  recordNumbersIn("docs/decisions/archive")
);
for (const number of recordNumbersIn("docs/decisions")) {
  assert.ok(
    !archivedRecordNumbers.has(number),
    `Decision number ${number} is taken by an archived record. Take the next number after the highest live or archived number.`
  );
}

const { targets } = readJson("docs/verification/targets.json");
assert.ok(Array.isArray(targets), "Verification must contain a targets array");
requireUnique(
  targets.map((target) => target.workspace),
  "verification workspaces"
);

for (const target of targets) {
  assert.ok(
    workspacePaths.includes(target.workspace),
    `Unknown verification workspace: ${target.workspace}`
  );
  requirePath(target.guide);
  assert.ok(
    target.guide.endsWith(".md"),
    `Verification guide must be Markdown: ${target.guide}`
  );
  requireText(
    readFileSync(nodePath.resolve(repository, target.guide), "utf-8"),
    `${target.guide} content`
  );
}

for (const workspace of workspacePaths) {
  assert.ok(
    primitives.some((primitive) =>
      primitive.roots.some(
        (path) => path === workspace || path.startsWith(`${workspace}/`)
      )
    ),
    `Add a primitives catalog entry for ${workspace}`
  );
  assert.ok(
    targets.some((target) => target.workspace === workspace),
    `Add a verification target and guide for ${workspace}`
  );
  const manifest = readJson(`${workspace}/package.json`);
  requireText(manifest.scripts?.verify, `${workspace} verify script`);
}
