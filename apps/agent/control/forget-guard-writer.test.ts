import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const sourceDirectory = path.join(import.meta.dirname, "../src");

const guardWriter = "forget/forget-guard.ts";

const forgetExecutor = "forget/forget-executor.ts";

const filesThatMayNameTheGuardTable = new Set([
  guardWriter,
  "personal-agent/forget-schema.ts",
  "storage-manifest/personal-agent-tables.ts",
]);

const filesThatMayCallTheGuardWriter = new Set([forgetExecutor]);

const sourceFilesIn = (directory: string): readonly string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "migrations" ? [] : sourceFilesIn(entryPath);
    }
    return entry.name.endsWith(".ts") ? [entryPath] : [];
  });

const namesTheGuardTable = (source: string) =>
  /\bforgetGuard\b|\bforget_guard\b/iu.test(source);

const usesTheGuardWriter = (source: string) =>
  /forget-guard\.ts|\b(?:open|close)ForgetGuard\b/u.test(source);

const sourcesBy = (matches: (source: string) => boolean) =>
  sourceFilesIn(sourceDirectory)
    .filter((file) => matches(readFileSync(file, "utf-8")))
    .map((file) => path.relative(sourceDirectory, file));

describe("The detectors of the Forget guard test", () => {
  it("catch a module that names the table, imports the writer, or calls it", () => {
    expect(namesTheGuardTable("db.insert(forgetGuard).values(row)")).toBe(true);
    expect(namesTheGuardTable("INSERT INTO FORGET_GUARD VALUES (0)")).toBe(
      true
    );
    expect(namesTheGuardTable("INSERT INTO forget_guard VALUES (0)")).toBe(
      true
    );
    expect(
      usesTheGuardWriter('import { openForgetGuard } from "../forget/x.ts"')
    ).toBe(true);
    expect(
      usesTheGuardWriter('import * as guard from "../forget/forget-guard.ts"')
    ).toBe(true);
    expect(usesTheGuardWriter("yield* closeForgetGuard()")).toBe(true);
    expect(usesTheGuardWriter("const notes = []")).toBe(false);
    expect(namesTheGuardTable("yield* openForgetGuard(owner)")).toBe(false);
  });
});

describe("The Forget guard row", () => {
  it("is named only by its writer module, its schema, and the manifest", () => {
    expect(
      sourcesBy(namesTheGuardTable).filter(
        (file) => !filesThatMayNameTheGuardTable.has(file)
      )
    ).toEqual([]);
  });

  it("is opened and closed only by the Forget executor", () => {
    expect(
      sourcesBy(usesTheGuardWriter).filter(
        (file) =>
          file !== guardWriter && !filesThatMayCallTheGuardWriter.has(file)
      )
    ).toEqual([]);
  });

  it("is written by one module only", () => {
    expect(
      sourcesBy((source) =>
        /\.(?:insert|delete|update)\(\s*forgetGuard/u.test(source)
      )
    ).toEqual([guardWriter]);
  });
});
