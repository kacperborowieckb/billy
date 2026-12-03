import { describe, expect, it } from "vitest";

import {
  errorFilesOf,
  importChainOf,
  importersOf,
  renderImportChains,
} from "./import-chain.ts";

const explained = [
  "../../node_modules/typescript/lib/lib.es2024.d.ts",
  "  Library 'lib.es2024.d.ts' specified in compilerOptions",
  "control/fake-a.ts",
  "  Matched by include pattern '.' in 'control/tsconfig.json'",
  "src/personal-agent/section.ts",
  `  Imported via "../src/personal-agent/section.ts" from file 'control/fake-a.ts'`,
  `  Imported via "../src/personal-agent/section.ts" from file 'control/fake-b.ts'`,
  "src/mcp/storage.ts",
  `  Imported via "../mcp/storage.ts" from file 'src/personal-agent/section.ts'`,
].join("\n");

describe("import chain of a type error", () => {
  it("follows the importers up to a control file", () => {
    expect(importChainOf("src/mcp/storage.ts", importersOf(explained))).toEqual(
      [
        "control/fake-a.ts",
        "src/personal-agent/section.ts",
        "src/mcp/storage.ts",
      ]
    );
  });

  it("finds the control file when an import cycle lists another importer first", () => {
    const cyclic = [
      "src/a.ts",
      `  Imported via "./b.ts" from file 'src/b.ts'`,
      `  Imported via "../src/a.ts" from file 'control/main.ts'`,
      "src/b.ts",
      `  Imported via "./b.ts" from file 'src/a.ts'`,
    ].join("\n");
    expect(importChainOf("src/b.ts", importersOf(cyclic))).toEqual([
      "control/main.ts",
      "src/a.ts",
      "src/b.ts",
    ]);
  });

  it("reads the files with errors from the compiler output", () => {
    const output = [
      "src/mcp/storage.ts(4,10): error TS2304: Cannot find name 'DurableObjectStorage'.",
      "src/mcp/storage.ts(9,1): error TS2304: Cannot find name 'RequestInfo'.",
    ].join("\n");
    expect(errorFilesOf(output)).toEqual(["src/mcp/storage.ts"]);
  });

  it("names the import chain from the control file", () => {
    expect(
      renderImportChains(["src/mcp/storage.ts"], importersOf(explained))
    ).toBe(
      "src/mcp/storage.ts is reached from control: control/fake-a.ts -> src/personal-agent/section.ts -> src/mcp/storage.ts"
    );
  });

  it("leaves out a file that control does not reach", () => {
    expect(renderImportChains(["src/other.ts"], importersOf(explained))).toBe(
      ""
    );
  });
});
