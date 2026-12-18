import type { ModelMessage } from "ai";
import { Option } from "effect";

import { sourceConnectionsOfRows } from "../approval/source-connections.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import { estimatedTokensOf } from "../model-gateway/estimated-tokens.ts";
import {
  leastTrusted,
  trustLevelOfContent,
  trustLevelOfParts,
} from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import {
  pageConnectionKind,
  withoutPageHost,
} from "../page-read/page-read-names.ts";
import { webSearchDestination } from "../web-search/web-search-names.ts";
import type { StoredConversationRow } from "./conversation.ts";
import { historyWithoutReasoning } from "./history-without-reasoning.ts";
import type { ConversationRowKind } from "./storage-values.ts";
import { assistantPartsOf, storedToolNameOf } from "./tool-steps.ts";

export interface RowStub {
  readonly kind: ConversationRowKind;
  readonly recordedAt: string;
  readonly tools: readonly string[];
  readonly connections: readonly string[];
}

export type CompactionChatItem = ModelMessage | { readonly stub: RowStub };

export interface CompactionBlock {
  readonly previousSummary: Option.Option<ModelMessage>;
  readonly chat: readonly CompactionChatItem[];
  readonly trustLevel: TrustLevel;
  readonly sourceConnections: readonly string[];
  readonly lastCompactedSequence: number;
}

interface StoredTurn {
  readonly eventId: string;
  readonly rows: readonly StoredConversationRow[];
}

export type CompactionLimits = Pick<
  BehaviorConfig,
  "compactionHistoryTokenLimit" | "compactionKeptTokens"
>;

export interface CompactionSources {
  readonly mcpCatalog: McpCatalog;
}

const storedTurnsOf = (rows: readonly StoredConversationRow[]) => {
  const turns: { eventId: string; rows: StoredConversationRow[] }[] = [];
  for (const row of rows) {
    const last = turns.at(-1);
    if (last?.eventId === row.eventId) {
      last.rows.push(row);
    } else {
      turns.push({ eventId: row.eventId, rows: [row] });
    }
  }
  return turns satisfies readonly StoredTurn[];
};

const storedTokensOf = ({ rows }: StoredTurn) =>
  historyWithoutReasoning(rows.map(({ message }) => message)).reduce(
    (tokens, message) => tokens + estimatedTokensOf(JSON.stringify(message)),
    0
  );

const historyTokensOf = (turns: readonly StoredTurn[]) =>
  turns.reduce((tokens, turn) => tokens + storedTokensOf(turn), 0);

const isChatTurn = ({ rows }: StoredTurn) =>
  rows.some(({ kind }) => kind === "input");

const newestChatTurnIndexOf = (turns: readonly StoredTurn[]) => {
  const index = turns.findLastIndex(isChatTurn);
  return index === -1 ? turns.length - 1 : index;
};

const firstIndexWithinTokens = (
  turns: readonly StoredTurn[],
  tokenLimit: number
) => {
  let firstIndex = turns.length;
  let tokens = 0;
  for (const turn of turns.toReversed()) {
    tokens += storedTokensOf(turn);
    if (tokens > tokenLimit) {
      break;
    }
    firstIndex -= 1;
  }
  return firstIndex;
};

const firstKeptIndexOf = (turns: readonly StoredTurn[], keptTokens: number) =>
  Math.min(
    firstIndexWithinTokens(turns, keptTokens),
    newestChatTurnIndexOf(turns)
  );

const toolNamesOf = (message: ModelMessage) => {
  const parts =
    message.role === "tool" ? message.content : assistantPartsOf(message);
  return parts.flatMap((part) =>
    part.type === "tool-call" || part.type === "tool-result"
      ? [storedToolNameOf(part.toolName)]
      : []
  );
};

export const unknownStubConnection = "unknown_connection";

const stubConnectionOf = (destination: string, catalog: McpCatalog) => {
  const named = withoutPageHost(destination);
  const isKnown =
    named === webSearchDestination ||
    named === pageConnectionKind ||
    mcpEntryOf(catalog, named) !== undefined;
  return isKnown ? named : unknownStubConnection;
};

const rowStubOf = (
  row: StoredConversationRow,
  catalog: McpCatalog
): RowStub => ({
  kind: row.kind,
  recordedAt: row.recordedAt,
  tools: [...new Set(toolNamesOf(row.message))],
  connections: [
    ...new Set(
      row.sourceConnections.map((source) => stubConnectionOf(source, catalog))
    ),
  ],
});

const chatItemOf = (
  row: StoredConversationRow,
  catalog: McpCatalog
): CompactionChatItem =>
  row.trustLevel === "owner" ? row.message : { stub: rowStubOf(row, catalog) };

export const compactionBlockOf = (
  rows: readonly StoredConversationRow[],
  limits: CompactionLimits,
  { mcpCatalog }: CompactionSources
): Option.Option<CompactionBlock> => {
  const turns = storedTurnsOf(rows.filter((row) => row.kind !== "summary"));
  if (historyTokensOf(turns) <= limits.compactionHistoryTokenLimit) {
    return Option.none();
  }
  const blockRows = turns
    .slice(0, firstKeptIndexOf(turns, limits.compactionKeptTokens))
    .flatMap((turn) => turn.rows);
  const lastRow = blockRows.at(-1);
  if (lastRow === undefined) {
    return Option.none();
  }
  const ownerSummaryRows = rows.filter(
    (row) => row.kind === "summary" && row.trustLevel === "owner"
  );
  const sentRows = [
    ...ownerSummaryRows,
    ...blockRows.filter((row) => row.trustLevel === "owner"),
  ];
  const trustLevel = leastTrusted([
    trustLevelOfParts(sentRows),
    trustLevelOfContent(sentRows.map((row) => row.message)),
  ]);
  return Option.some({
    previousSummary: Option.fromNullishOr(ownerSummaryRows[0]?.message),
    chat: blockRows.map((row) => chatItemOf(row, mcpCatalog)),
    trustLevel,
    sourceConnections:
      trustLevel === "owner" ? [] : sourceConnectionsOfRows(sentRows),
    lastCompactedSequence: lastRow.sequence,
  });
};
