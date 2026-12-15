import type { ModelMessage } from "ai";
import { Option } from "effect";

import { sourceConnectionsOfRows } from "../approval/source-connections.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { estimatedTokensOf } from "../model-gateway/estimated-tokens.ts";
import { trustLevelOfParts } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { StoredConversationRow } from "./conversation.ts";
import { historyWithoutReasoning } from "./history-without-reasoning.ts";

export interface CompactionBlock {
  readonly previousSummary: Option.Option<ModelMessage>;
  readonly messages: readonly ModelMessage[];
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

export const compactionBlockOf = (
  rows: readonly StoredConversationRow[],
  limits: CompactionLimits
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
  const summaryRows = rows.filter((row) => row.kind === "summary");
  const readRows = [...summaryRows, ...blockRows];
  return Option.some({
    previousSummary: Option.fromNullishOr(summaryRows[0]?.message),
    messages: blockRows.map((row) => row.message),
    trustLevel: trustLevelOfParts(readRows),
    sourceConnections: sourceConnectionsOfRows(readRows),
    lastCompactedSequence: lastRow.sequence,
  });
};
