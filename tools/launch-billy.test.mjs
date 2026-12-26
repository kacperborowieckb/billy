import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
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

import { isVersionAtLeast } from "./version-order.mjs";

const launcher = fileURLToPath(new URL("../billy", import.meta.url));

const systemTools = ["dirname", "sh"];

const pathOfTool = (tool) =>
  spawnSync("/bin/sh", ["-c", `command -v ${tool}`], {
    encoding: "utf-8",
  }).stdout.trim();

const runWith = (context, tools, { args, command = launcher }) => {
  const directory = mkdtempSync(nodePath.join(tmpdir(), "launch-billy-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const bin = nodePath.join(directory, "bin");
  mkdirSync(bin);
  for (const tool of systemTools) {
    symlinkSync(pathOfTool(tool), nodePath.join(bin, tool));
  }
  for (const [name, script] of Object.entries(tools)) {
    const file = nodePath.join(bin, name);
    writeFileSync(file, script);
    chmodSync(file, 0o755);
  }
  const { status, stdout, stderr } = spawnSync(command, args, {
    encoding: "utf-8",
    env: { PATH: bin, HOME: directory },
  });
  return { status, output: `${stdout}${stderr}` };
};

const realNode = `#!/bin/sh\nexec "${process.execPath}" "$@"\n`;

test("compares versions by number", () => {
  assert.equal(isVersionAtLeast("24.15.0", ">=24.15.0"), true);
  assert.equal(isVersionAtLeast("26.2.0", ">=24.15.0"), true);
  assert.equal(isVersionAtLeast("24.9.1", ">=24.15.0"), false);
  assert.equal(isVersionAtLeast("22.20.0", ">=24.15.0"), false);
});

test("says how to get Node.js when it is missing", (context) => {
  const { status, output } = runWith(context, {}, { args: ["delete"] });
  assert.equal(status, 1);
  assert.match(output, /https:\/\/nodejs\.org/u);
});

test("says how to get pnpm when it is missing", (context) => {
  const { status, output } = runWith(
    context,
    { node: realNode },
    { args: ["delete"] }
  );
  assert.equal(status, 1);
  assert.match(output, /npm install --global pnpm/u);
});

test("shows the output of a failed install and stops", (context) => {
  const pnpm =
    '#!/bin/sh\n[ "$1" = "--version" ] && exit 0\necho "no space left on device"\nexit 1\n';
  const { status, output } = runWith(
    context,
    { node: realNode, pnpm },
    {
      args: ["delete"],
    }
  );
  assert.equal(status, 1);
  assert.match(output, /no space left on device/u);
  assert.match(output, /run the command again/u);
});

test("shows the commands for an unknown one", (context) => {
  const { status, output } = runWith(
    context,
    { node: realNode },
    { args: ["remove"] }
  );
  assert.equal(status, 1);
  assert.match(output, /Usage: \.\/billy <command>/u);
  assert.match(output, /delete/u);
});

test("works from a folder with a symbolic link in its path", (context) => {
  const directory = mkdtempSync(nodePath.join(tmpdir(), "launch-billy-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const link = nodePath.join(directory, "billy-clone");
  symlinkSync(nodePath.dirname(launcher), link);

  const { status, output } = runWith(
    context,
    { node: realNode },
    { args: [], command: nodePath.join(link, "billy") }
  );
  assert.equal(status, 1);
  assert.match(output, /Usage: \.\/billy <command>/u);
});
