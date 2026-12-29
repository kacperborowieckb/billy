import { readFileSync, writeFileSync } from "node:fs";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { mcpCatalogEntryOf } from "../src/mcp/mcp-catalog.ts";
import { toolCopyOf } from "../src/mcp/mcp-hub-results.ts";
import { fingerprintedMcpCopiesOf } from "../src/mcp/mcp-tool-fingerprint.ts";
import type { FingerprintedMcpToolCopy } from "../src/mcp/mcp-tool-fingerprint.ts";
import { fakeMcpTools } from "./fake-mcp-server.ts";
import { mcpProfilePath, readMcpProfile } from "./mcp-profile-file.ts";
import { writeMcpProfileDraft } from "./mcp-profile-write.ts";
import { makeTestDirectory } from "./test-directory.ts";

const serverTools = await fingerprintedMcpCopiesOf(
  fakeMcpTools.map(toolCopyOf)
);

const catalogId = "fake_server";

const header = {
  catalogId,
  displayName: "Fake server",
  description: "The fake MCP server.",
  serverUrl: "https://mcp.test.example/mcp",
};

const profileFolder = (tools: readonly unknown[] = []) => {
  const directory = makeTestDirectory("mcp-profile-");
  writeFileSync(
    mcpProfilePath(directory, catalogId),
    JSON.stringify({ ...header, tools })
  );
  return directory;
};

const draft = (
  directory: string,
  tools: readonly FingerprintedMcpToolCopy[] = serverTools
) =>
  Effect.runPromise(
    writeMcpProfileDraft({
      directory,
      catalogId,
      readDefinitions: Effect.succeed(tools),
    })
  );

const writtenText = (directory: string) =>
  readFileSync(mcpProfilePath(directory, catalogId), "utf-8");

const writtenTool = (directory: string, name: string) =>
  mcpCatalogEntryOf(JSON.parse(writtenText(directory))).tools.find(
    (tool) => tool.name === name
  );

const serverTool = (name: string) => {
  const tool = serverTools.find((candidate) => candidate.name === name);
  if (tool === undefined) {
    throw new Error(`The fake MCP server has no tool ${name}`);
  }
  return tool;
};

const withTool = (
  name: string,
  change: Partial<FingerprintedMcpToolCopy>
): readonly FingerprintedMcpToolCopy[] =>
  serverTools.map((tool) =>
    tool.name === name ? { ...tool, ...change } : tool
  );

const newFingerprint = "C".repeat(43);

describe("the draft of an MCP profile", () => {
  it("writes each tool of the fake server with its kind and pins only the reads", async () => {
    const directory = profileFolder();

    const report = await draft(directory);

    const profile = await Effect.runPromise(
      readMcpProfile(mcpProfilePath(directory, catalogId), catalogId)
    );
    expect(profile.tools.map(({ name }) => name)).toEqual(
      serverTools.map(({ name }) => name).toSorted()
    );
    expect(profile.tools.filter((tool) => tool.kind)).toEqual([]);
    expect(writtenTool(directory, "search")).toEqual({
      name: "search",
      fingerprint: serverTool("search").fingerprint,
      drafted: {
        annotationKind: "read",
        fingerprint: serverTool("search").fingerprint,
      },
    });
    expect(writtenTool(directory, "archive_page")).toEqual({
      name: "archive_page",
      drafted: {
        annotationKind: "destructive",
        fingerprint: serverTool("archive_page").fingerprint,
      },
    });
    expect(
      profile.tools
        .filter((tool) => tool.fingerprint !== undefined)
        .map(({ name }) => name)
    ).toEqual(
      profile.tools
        .filter((tool) => tool.drafted?.annotationKind === "read")
        .map(({ name }) => name)
    );
    expect(report).toContain(
      "search: no earlier draft record, kind from the annotations read; pin proposed"
    );
    expect(report).toContain("Search the pages by keywords");
  });

  it("shows only the changed tool, updates the pin of a read, and keeps the decisions of the Operator", async () => {
    const directory = profileFolder([
      {
        name: "search",
        kind: "read",
        summary: "search {query}",
        fingerprint: serverTool("search").fingerprint,
      },
    ]);
    await draft(directory);

    const report = await draft(
      directory,
      withTool("search", { fingerprint: newFingerprint })
    );

    expect(writtenTool(directory, "search")).toEqual({
      name: "search",
      kind: "read",
      summary: "search {query}",
      fingerprint: newFingerprint,
      drafted: {
        annotationKind: "read",
        fingerprint: newFingerprint,
      },
    });
    expect(report).toContain("search: definition changed; pin updated");
    expect(report).not.toContain("fetch:");
  });

  it("keeps the old pin of a tool that is no longer a read", async () => {
    const directory = profileFolder([
      {
        name: "search",
        kind: "read",
        fingerprint: serverTool("search").fingerprint,
      },
    ]);
    await draft(directory);

    const report = await draft(
      directory,
      withTool("search", { fingerprint: newFingerprint, annotations: {} })
    );

    expect(writtenTool(directory, "search")?.fingerprint).toBe(
      serverTool("search").fingerprint
    );
    expect(report).toContain(
      "search: definition changed, kind from the annotations read -> destructive (the profile sets read); old pin kept"
    );
  });

  it("does not pin a read again after the Operator removed its pin", async () => {
    const drafted = {
      annotationKind: "read",
      fingerprint: serverTool("search").fingerprint,
    };
    const directory = profileFolder([{ name: "search", drafted }]);

    await draft(directory, withTool("search", { fingerprint: newFingerprint }));

    expect(writtenTool(directory, "search")?.fingerprint).toBeUndefined();
  });

  it("keeps a tool that the server no longer lists, and asks for a reason", async () => {
    const directory = profileFolder();
    await draft(directory);
    const withoutSearch = serverTools.filter(({ name }) => name !== "search");

    const report = await draft(directory, withoutSearch);
    const second = await draft(directory, withoutSearch);

    expect(writtenTool(directory, "search")).toEqual({
      name: "search",
      fingerprint: serverTool("search").fingerprint,
      drafted: {
        annotationKind: "read",
        fingerprint: serverTool("search").fingerprint,
        absent: true,
      },
    });
    expect(report).toContain("search: the server no longer lists it");
    expect(second).toContain("No change");
  });

  it("does not restore a removed pin when a read comes back after an absence", async () => {
    const drafted = {
      annotationKind: "read",
      fingerprint: serverTool("search").fingerprint,
    };
    const directory = profileFolder([{ name: "search", drafted }]);

    await draft(directory, []);
    const report = await draft(directory);

    expect(writtenTool(directory, "search")).toEqual({
      name: "search",
      drafted,
    });
    expect(report).toContain("search: listed again; not pinned");
  });

  it("leaves out a name that a profile cannot list, shows its hidden characters, and reports no change", async () => {
    const directory = profileFolder();
    const before = writtenText(directory);
    const hidden = String.fromCodePoint(0x20_2e);
    const unlistable = [`bad${hidden}name`, "a".repeat(129)].map((name) => ({
      ...serverTool("search"),
      name,
    }));

    const first = await draft(directory, unlistable);
    const second = await draft(directory, unlistable);

    expect(second).toBe(first);
    expect(first).toContain("No change since the last draft");
    expect(first).toContain("cannot list these names");
    expect(first).toContain("bad\\u202ename");
    expect(writtenText(directory)).toBe(before);
  });

  it("keeps an edit that the Operator saves while the tool list is fetched", async () => {
    const directory = profileFolder();
    const marked = { name: "trash_page", deletion: { _tag: "Always" } };

    await Effect.runPromise(
      writeMcpProfileDraft({
        directory,
        catalogId,
        readDefinitions: Effect.sync(() => {
          writeFileSync(
            mcpProfilePath(directory, catalogId),
            JSON.stringify({ ...header, tools: [marked] })
          );
          return serverTools;
        }),
      })
    );

    expect(writtenTool(directory, "trash_page")).toMatchObject(marked);
  });
});
