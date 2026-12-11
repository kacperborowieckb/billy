import { randomUUID } from "node:crypto";
import { closeSync, openSync, unlinkSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

const mebibyte = 1024 * 1024;
const requiredBytes = 512 * mebibyte;
const chunk = Buffer.alloc(4 * mebibyte);

const openUnlinkedFile = (directory) => {
  const path = nodePath.join(directory, `verify-space-${randomUUID()}`);
  const file = openSync(path, "wx");
  unlinkSync(path);
  return file;
};

const fill = (file, bytes, write) => {
  let remaining = bytes;
  while (remaining > 0) {
    remaining -= write(file, chunk.subarray(0, remaining));
  }
};

const proveWritable = (directory, bytes, write) => {
  const file = openUnlinkedFile(directory);
  try {
    fill(file, bytes, write);
  } finally {
    closeSync(file);
  }
};

export const temporaryStorageProblem = (
  directory,
  { bytes = requiredBytes, write = writeSync } = {}
) => {
  try {
    proveWritable(directory, bytes, write);
    return null;
  } catch (error) {
    return [
      `Temporary directory ${directory} cannot take ${Math.ceil(bytes / mebibyte)} MiB: ${error.message}`,
      "pnpm verify needs this space. Without it, the worker tests fail with SQLITE_IOERR.",
      `Free space in ${directory}, or run: TMPDIR=<folder on a disk> pnpm verify`,
      "A tmpfs can have a quota for each user, so it can refuse writes while df shows free space.",
    ].join("\n");
  }
};

if (import.meta.main) {
  const problem = temporaryStorageProblem(tmpdir());
  if (problem !== null) {
    console.error(problem);
    process.exitCode = 1;
  }
}
