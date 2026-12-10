import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { onTestFinished } from "vitest";

export const makeTestDirectory = (prefix: string) => {
  const directory = mkdtempSync(nodePath.join(tmpdir(), prefix));
  onTestFinished(() => {
    chmodSync(directory, 0o700);
    rmSync(directory, { recursive: true, force: true });
  });
  return directory;
};
