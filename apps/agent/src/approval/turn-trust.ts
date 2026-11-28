import type { ModelMessage } from "ai";
import { Option } from "effect";

import { holdsUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import {
  mergedSourceConnections,
  sourceConnectionsOfResults,
  toolResultsOf,
} from "./source-connections.ts";
import type { ToolResultOfTurn } from "./source-connections.ts";

export interface TrustLevelChange {
  readonly trustLevel: "untrusted";
  readonly toolCallId: string;
  readonly toolName: string;
}

export interface TurnTrust {
  readonly current: () => TrustLevel;
  readonly change: () => Option.Option<TrustLevelChange>;
  readonly sourceConnections: () => readonly string[];
  readonly readToolResults: (results: readonly ToolResultOfTurn[]) => void;
}

const untrustedChangeOf = (
  results: readonly ToolResultOfTurn[]
): Option.Option<TrustLevelChange> =>
  Option.fromNullishOr(
    results.find((result) => holdsUntrustedContent(result.output))
  ).pipe(
    Option.map(({ toolCallId, toolName }) => ({
      trustLevel: "untrusted",
      toolCallId,
      toolName,
    }))
  );

interface TurnStart {
  readonly trustLevel: TrustLevel;
  readonly sourceConnections: readonly string[];
}

const turnTrust = (
  start: TurnStart,
  followsToolResults: boolean,
  earlierMessagesOfTurn: readonly ModelMessage[]
): TurnTrust => {
  let change = Option.none<TrustLevelChange>();
  let { sourceConnections } = start;
  const readToolResults = (results: readonly ToolResultOfTurn[]) => {
    if (!followsToolResults) {
      return;
    }
    sourceConnections = mergedSourceConnections([
      sourceConnections,
      sourceConnectionsOfResults(results),
    ]);
    if (start.trustLevel === "owner" && Option.isNone(change)) {
      change = untrustedChangeOf(results);
    }
  };
  readToolResults(toolResultsOf(earlierMessagesOfTurn));
  return {
    current: () => (Option.isSome(change) ? "untrusted" : start.trustLevel),
    change: () => change,
    sourceConnections: () => sourceConnections,
    readToolResults,
  };
};

export const turnTrustFollowingToolResults = (
  trustLevel: TrustLevel,
  earlierMessagesOfTurn: readonly ModelMessage[],
  sourceConnections: readonly string[] = []
): TurnTrust =>
  turnTrust({ trustLevel, sourceConnections }, true, earlierMessagesOfTurn);

export const fixedTurnTrust = (trustLevel: TrustLevel): TurnTrust =>
  turnTrust({ trustLevel, sourceConnections: [] }, false, []);

export interface TurnTrustSource {
  readonly trustLevel: TrustLevel;
  readonly historyTrustLevel: TrustLevel;
  readonly requestSourceConnections: readonly string[];
  readonly inputs: readonly ModelMessage[];
  readonly turnContext: string;
  readonly listsUntrustedPendingApproval?: boolean | undefined;
}

const startTrustLevelOf = ({
  trustLevel,
  historyTrustLevel,
  inputs,
  turnContext,
  listsUntrustedPendingApproval,
}: TurnTrustSource): TrustLevel =>
  trustLevel === "owner" &&
  (historyTrustLevel === "untrusted" ||
    listsUntrustedPendingApproval === true ||
    holdsUntrustedContent([inputs, turnContext]))
    ? "untrusted"
    : trustLevel;

export const turnTrustGiven = (
  source: TurnTrustSource,
  earlierMessagesOfTurn: readonly ModelMessage[]
): TurnTrust =>
  turnTrustFollowingToolResults(
    startTrustLevelOf(source),
    earlierMessagesOfTurn,
    source.requestSourceConnections
  );
