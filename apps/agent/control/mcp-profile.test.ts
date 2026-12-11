import { chmodSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { productionMcpCatalog } from "../src/mcp/mcp-catalog-for-env.ts";
import {
  mcpCatalogEntryOf,
  mcpCatalogProblems,
} from "../src/mcp/mcp-catalog.ts";
import { toolCopyOf } from "../src/mcp/mcp-hub-results.ts";
import { fingerprintedMcpCopiesOf } from "../src/mcp/mcp-tool-fingerprint.ts";
import type { FingerprintedMcpToolCopy } from "../src/mcp/mcp-tool-fingerprint.ts";
import { fakeMcpTools } from "./fake-mcp-server.ts";
import {
  mcpProfileDirectory,
  mcpProfilePath,
  readMcpProfile,
} from "./mcp-profile-file.ts";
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

const profileFolder = (
  tools: readonly unknown[] = [],
  settings: Readonly<Record<string, unknown>> = {}
) => {
  const directory = makeTestDirectory("mcp-profile-");
  writeFileSync(
    mcpProfilePath(directory, catalogId),
    JSON.stringify({ ...header, ...settings, tools })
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

const profileFiles = readdirSync(mcpProfileDirectory)
  .filter((file) => file.endsWith(".json"))
  .map((file) => ({
    catalogId: nodePath.basename(file, ".json"),
    path: nodePath.join(mcpProfileDirectory, file),
  }));

describe("the MCP profile data files", () => {
  it("are all in the production catalog", () => {
    expect(
      productionMcpCatalog.map((entry) => entry.catalogId).toSorted()
    ).toEqual(profileFiles.map((file) => file.catalogId).toSorted());
  });

  it.each(profileFiles)(
    "decodes $catalogId with no problems, and each tool is drafted or has a reason to stay",
    async (file) => {
      const profile = await Effect.runPromise(
        readMcpProfile(file.path, file.catalogId)
      );

      expect(mcpCatalogProblems([profile])).toEqual([]);
      expect(
        profile.tools
          .filter(
            ({ drafted, reasonToKeep }) =>
              (drafted !== undefined && drafted.absent !== true) ===
              (reasonToKeep !== undefined)
          )
          .map(({ name }) => name)
      ).toEqual([]);
    }
  );
});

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

  it("shows nothing and keeps the file when the server did not change", async () => {
    const directory = profileFolder();
    await draft(directory);
    const first = writtenText(directory);

    const report = await draft(directory);

    expect(report).toBe(
      `No change since the last draft of ${mcpProfilePath(directory, catalogId)}.`
    );
    expect(writtenText(directory)).toBe(first);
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

  it("proposes a pin for a read that the Operator listed before the first draft", async () => {
    const directory = profileFolder([
      { name: "search", summary: "search {query}" },
    ]);

    await draft(directory);

    expect(writtenTool(directory, "search")?.fingerprint).toBe(
      serverTool("search").fingerprint
    );
  });

  it("proposes a pin when a tool becomes a read", async () => {
    const drafted = {
      annotationKind: "write",
      fingerprint: serverTool("search").fingerprint,
    };
    const directory = profileFolder([{ name: "search", drafted }]);

    await draft(directory);

    expect(writtenTool(directory, "search")?.fingerprint).toBe(
      serverTool("search").fingerprint
    );
  });

  it("lists each tool name that the MCP specification permits", async () => {
    const directory = profileFolder();
    const names = ["admin.tools.list", "_2fa.reset", "a".repeat(128)];

    const report = await draft(
      directory,
      names.map((name) => ({ ...serverTool("search"), name }))
    );

    for (const name of names) {
      expect(writtenTool(directory, name)?.name).toBe(name);
    }
    expect(report).not.toContain("cannot list these names");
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

  it("fails with the profile path and keeps the file when it cannot be written", async () => {
    const directory = profileFolder();
    const before = writtenText(directory);
    chmodSync(directory, 0o500);

    await expect(draft(directory)).rejects.toMatchObject({
      _tag: "McpProfileUnusable",
      path: mcpProfilePath(directory, catalogId),
    });
    expect(writtenText(directory)).toBe(before);
    expect(readdirSync(directory)).toEqual([`${catalogId}.json`]);
  });

  it("keeps the authorization request of a profile, and refuses a key that it does not know", async () => {
    const authorizationRequest = {
      scopes: ["pages.read"],
      parameters: { access_type: "offline" },
    };
    const directory = profileFolder([], { authorizationRequest });

    await draft(directory);

    expect(
      mcpCatalogEntryOf(JSON.parse(writtenText(directory))).authorizationRequest
    ).toEqual(authorizationRequest);
    await expect(
      draft(
        profileFolder([], { authorizationRequest: { scope: ["pages.read"] } })
      )
    ).rejects.toThrow("scope");
  });
});
