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
  readonly ownerWords: () => Option.Option<string>;
  readonly unexposedOwnerWords: () => Option.Option<string>;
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
  readonly ownerWords: Option.Option<string>;
  readonly unexposedOwnerWords: Option.Option<string>;
}

const turnTrust = (
  start: TurnStart,
  followsToolResults: boolean,
  earlierMessagesOfTurn: readonly ModelMessage[]
): TurnTrust => {
  let change = Option.none<TrustLevelChange>();
  let { sourceConnections, unexposedOwnerWords } = start;
  const readToolResults = (results: readonly ToolResultOfTurn[]) => {
    if (!followsToolResults) {
      return;
    }
    sourceConnections = mergedSourceConnections([
      sourceConnections,
      sourceConnectionsOfResults(results),
    ]);
    const untrustedResult = untrustedChangeOf(results);
    if (Option.isSome(untrustedResult)) {
      unexposedOwnerWords = Option.none();
    }
    if (start.trustLevel === "owner" && Option.isNone(change)) {
      change = untrustedResult;
    }
  };
  readToolResults(toolResultsOf(earlierMessagesOfTurn));
  return {
    current: () => (Option.isSome(change) ? "untrusted" : start.trustLevel),
    change: () => change,
    sourceConnections: () => sourceConnections,
    ownerWords: () => start.ownerWords,
    unexposedOwnerWords: () => unexposedOwnerWords,
    readToolResults,
  };
};

export const turnTrustFollowingToolResults = (
  trustLevel: TrustLevel,
  earlierMessagesOfTurn: readonly ModelMessage[],
  sourceConnections: readonly string[] = []
): TurnTrust =>
  turnTrust(
    {
      trustLevel,
      sourceConnections,
      ownerWords: Option.none(),
      unexposedOwnerWords: Option.none(),
    },
    true,
    earlierMessagesOfTurn
  );

export const fixedTurnTrust = (trustLevel: TrustLevel): TurnTrust =>
  turnTrust(
    {
      trustLevel,
      sourceConnections: [],
      ownerWords: Option.none(),
      unexposedOwnerWords: Option.none(),
    },
    false,
    []
  );

export interface TurnTrustSource {
  readonly trustLevel: TrustLevel;
  readonly historyTrustLevel: TrustLevel;
  readonly requestSourceConnections: readonly string[];
  readonly inputs: readonly ModelMessage[];
  readonly turnContext: string;
  readonly listsUntrustedPendingApproval?: boolean | undefined;
  readonly ownerWords?: string | undefined;
  readonly ownerContext?: unknown;
}

const holdsOutsideTextOfThisTurn = ({
  trustLevel,
  inputs,
  turnContext,
}: TurnTrustSource) =>
  trustLevel === "untrusted" || holdsUntrustedContent([inputs, turnContext]);

const unexposedOwnerWordsOf = (
  source: TurnTrustSource
): Option.Option<string> =>
  holdsOutsideTextOfThisTurn(source)
    ? Option.none()
    : Option.fromNullishOr(source.ownerWords);

const startTrustLevelOf = ({
  trustLevel,
  historyTrustLevel,
  inputs,
  turnContext,
  listsUntrustedPendingApproval,
  ownerContext,
}: TurnTrustSource): TrustLevel =>
  trustLevel === "owner" &&
  (historyTrustLevel === "untrusted" ||
    listsUntrustedPendingApproval === true ||
    holdsUntrustedContent([inputs, turnContext, ownerContext]))
    ? "untrusted"
    : trustLevel;

export const turnTrustGiven = (
  source: TurnTrustSource,
  earlierMessagesOfTurn: readonly ModelMessage[]
): TurnTrust =>
  turnTrust(
    {
      trustLevel: startTrustLevelOf(source),
      sourceConnections: source.requestSourceConnections,
      ownerWords: Option.fromNullishOr(source.ownerWords),
      unexposedOwnerWords: unexposedOwnerWordsOf(source),
    },
    true,
    earlierMessagesOfTurn
  );
