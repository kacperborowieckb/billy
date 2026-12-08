import { mcpAnnotationKindOf } from "../src/mcp/mcp-annotation-kind.ts";
import { isMcpCatalogToolName } from "../src/mcp/mcp-catalog.ts";
import type {
  McpCatalogEntry,
  McpCatalogTool,
} from "../src/mcp/mcp-catalog.ts";
import type { FingerprintedMcpToolCopy } from "../src/mcp/mcp-tool-fingerprint.ts";

export interface McpProfileDraft {
  readonly profile: McpCatalogEntry;
  readonly changes: readonly string[];
  readonly refusedNames: readonly string[];
  readonly toReview: readonly FingerprintedMcpToolCopy[];
}

interface DraftedTool {
  readonly listed: McpCatalogTool;
  readonly change?: string;
  readonly toReview?: FingerprintedMcpToolCopy;
}

const draftedFactsOf = ({
  annotations,
  fingerprint,
}: FingerprintedMcpToolCopy) => ({
  annotationKind: mcpAnnotationKindOf(annotations),
  fingerprint,
});

type DraftedFacts = ReturnType<typeof draftedFactsOf>;

const pinStateOf = (
  before: McpCatalogTool,
  after: McpCatalogTool,
  { fingerprint }: DraftedFacts
) => {
  if (after.fingerprint === undefined) {
    return "not pinned";
  }
  if (after.fingerprint !== fingerprint) {
    return "old pin kept, so the profile can only raise the class";
  }
  if (before.fingerprint === undefined) {
    return "pin proposed";
  }
  return before.fingerprint === fingerprint ? "pinned" : "pin updated";
};

const differencesOf = (
  { drafted, kind }: McpCatalogTool,
  facts: DraftedFacts
) => {
  if (drafted === undefined) {
    return [
      `no earlier draft record, kind from the annotations ${facts.annotationKind}`,
    ];
  }
  const differences = drafted.absent ? ["listed again"] : [];
  if (drafted.fingerprint !== facts.fingerprint) {
    differences.push("definition changed");
  }
  if (drafted.annotationKind !== facts.annotationKind) {
    const kept = kind === undefined ? "" : ` (the profile sets ${kind})`;
    differences.push(
      `kind from the annotations ${drafted.annotationKind} -> ${facts.annotationKind}${kept}`
    );
  }
  return differences;
};

const draftedToolOf = (
  listed: McpCatalogTool,
  tool: FingerprintedMcpToolCopy
): DraftedTool => {
  const facts = draftedFactsOf(tool);
  const differences = differencesOf(listed, facts);
  if (differences.length === 0) {
    return { listed };
  }
  const isRead = facts.annotationKind === "read";
  const becameRead = isRead && listed.drafted?.annotationKind !== "read";
  const pins = becameRead || (isRead && listed.fingerprint !== undefined);
  const { reasonToKeep: _noLongerAbsent, ...kept } = listed;
  const after: McpCatalogTool = {
    ...kept,
    ...(pins ? { fingerprint: tool.fingerprint } : {}),
    drafted: facts,
  };
  return {
    listed: after,
    change: `${listed.name}: ${differences.join(", ")}; ${pinStateOf(listed, after, facts)}`,
    toReview: tool,
  };
};

const absentToolOf = (listed: McpCatalogTool): DraftedTool => {
  const { drafted } = listed;
  return drafted === undefined || drafted.absent
    ? { listed }
    : {
        listed: { ...listed, drafted: { ...drafted, absent: true } },
        change: `${listed.name}: the server no longer lists it; record a reasonToKeep or remove it`,
      };
};

export const draftMcpProfile = (
  profile: McpCatalogEntry,
  tools: readonly FingerprintedMcpToolCopy[]
): McpProfileDraft => {
  const listable = tools.filter(({ name }) => isMcpCatalogToolName(name));
  const served = new Map(listable.map((tool) => [tool.name, tool]));
  const listedNames = new Set(profile.tools.map(({ name }) => name));
  const drafted = [
    ...profile.tools.map((listed) => {
      const tool = served.get(listed.name);
      return tool === undefined
        ? absentToolOf(listed)
        : draftedToolOf(listed, tool);
    }),
    ...listable
      .filter(({ name }) => !listedNames.has(name))
      .toSorted((left, right) => (left.name < right.name ? -1 : 1))
      .map((tool) => draftedToolOf({ name: tool.name }, tool)),
  ];
  return {
    profile: { ...profile, tools: drafted.map(({ listed }) => listed) },
    changes: drafted.flatMap(({ change }) => change ?? []),
    refusedNames: tools
      .map(({ name }) => name)
      .filter((name) => !isMcpCatalogToolName(name)),
    toReview: drafted.flatMap(({ toReview }) => toReview ?? []),
  };
};
