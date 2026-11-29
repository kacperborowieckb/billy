import { mcpAnnotationRiskClassOf } from "../src/mcp/mcp-annotation-risk-class.ts";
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
  annotationRiskClass: mcpAnnotationRiskClassOf(annotations),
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
  { drafted, riskClass }: McpCatalogTool,
  facts: DraftedFacts
) => {
  if (drafted === undefined) {
    return [
      `no earlier draft record, class from the annotations ${facts.annotationRiskClass}`,
    ];
  }
  const differences =
    drafted.fingerprint === facts.fingerprint ? [] : ["definition changed"];
  if (drafted.annotationRiskClass !== facts.annotationRiskClass) {
    const kept =
      riskClass === undefined ? "" : ` (the profile sets ${riskClass})`;
    differences.push(
      `class from the annotations ${drafted.annotationRiskClass} -> ${facts.annotationRiskClass}${kept}`
    );
  }
  return differences;
};

const wasNotARead = ({ drafted }: McpCatalogTool) =>
  drafted !== undefined && drafted.annotationRiskClass !== "read";

const draftedToolOf = (
  listed: McpCatalogTool,
  tool: FingerprintedMcpToolCopy,
  { isNewEntry }: { readonly isNewEntry: boolean }
): DraftedTool => {
  const facts = draftedFactsOf(tool);
  const differences = differencesOf(listed, facts);
  if (differences.length === 0) {
    return { listed };
  }
  const pins =
    facts.annotationRiskClass === "read" &&
    (isNewEntry || wasNotARead(listed) || listed.fingerprint !== undefined);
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
  const { drafted, ...kept } = listed;
  return drafted === undefined
    ? { listed }
    : {
        listed: kept,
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
        : draftedToolOf(listed, tool, { isNewEntry: false });
    }),
    ...listable
      .filter(({ name }) => !listedNames.has(name))
      .toSorted((left, right) => (left.name < right.name ? -1 : 1))
      .map((tool) =>
        draftedToolOf({ name: tool.name }, tool, { isNewEntry: true })
      ),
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
