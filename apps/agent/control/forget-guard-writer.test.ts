import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const sourceDirectory = path.join(import.meta.dirname, "../src");

const guardWriter = "forget/forget-guard.ts";

const filesThatMayNameTheGuard = new Set([
  guardWriter,
  "personal-agent/forget-schema.ts",
  "storage-manifest/personal-agent-tables.ts",
]);

const sourceFilesIn = (directory: string): readonly string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "migrations" ? [] : sourceFilesIn(entryPath);
    }
    return entry.name.endsWith(".ts") ? [entryPath] : [];
  });

const namesTheGuard = /forgetGuard|forget_guard/u;

describe("The Forget guard row", () => {
  it("is named only by its executor module, its schema, and the manifest", () => {
    const namingFiles = sourceFilesIn(sourceDirectory)
      .filter((file) => namesTheGuard.test(readFileSync(file, "utf-8")))
      .map((file) => path.relative(sourceDirectory, file));

    expect(
      namingFiles.filter((file) => !filesThatMayNameTheGuard.has(file))
    ).toEqual([]);
  });

  it("is written by one module only", () => {
    const writers = sourceFilesIn(sourceDirectory)
      .filter((file) =>
        /\.(?:insert|delete|update)\(\s*forgetGuard/u.test(
          readFileSync(file, "utf-8")
        )
      )
      .map((file) => path.relative(sourceDirectory, file));

    expect(writers).toEqual([guardWriter]);
  });
});
