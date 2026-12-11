import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { temporaryStorageProblem } from "./temporary-storage.mjs";

const script = fileURLToPath(new URL("temporary-storage.mjs", import.meta.url));

const emptyDirectory = (context) => {
  const directory = mkdtempSync(nodePath.join(tmpdir(), "temporary-storage-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
};

const fullAfter = (capacity) => {
  let used = 0;
  return (file, bytes) => {
    if (used >= capacity) {
      throw new Error("ENOSPC: no space left on device, write");
    }
    const written = writeSync(file, bytes.subarray(0, capacity - used));
    used += written;
    return written;
  };
};

test("accepts a directory that takes the bytes and leaves it empty", (context) => {
  const directory = emptyDirectory(context);

  assert.equal(temporaryStorageProblem(directory, { bytes: 1024 }), null);
  assert.deepEqual(readdirSync(directory), []);
});

test("names a directory that becomes full and leaves it empty", (context) => {
  const directory = emptyDirectory(context);

  const problem = temporaryStorageProblem(directory, {
    bytes: 2048,
    write: fullAfter(1024),
  });

  assert.ok(problem.includes(`Temporary directory ${directory} cannot take`));
  assert.ok(problem.includes("ENOSPC"));
  assert.deepEqual(readdirSync(directory), []);
});

test("the command fails and names the directory in TMPDIR", (context) => {
  const missing = nodePath.join(emptyDirectory(context), "missing");

  const run = spawnSync(process.execPath, [script], {
    env: { ...process.env, TMPDIR: missing },
    encoding: "utf-8",
  });

  assert.equal(run.status, 1);
  assert.ok(run.stderr.includes(`Temporary directory ${missing} cannot take`));
});
