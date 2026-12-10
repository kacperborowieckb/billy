import type { ModelMessage } from "ai";
import { Option } from "effect";

import { holdsUntrustedFileText } from "../file/file-text.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import { foundUrlsOfResults, isFoundAmong, urlsInText } from "./found-urls.ts";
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
  readonly gotUntrustedFileText: () => boolean;
  readonly ownerWords: () => Option.Option<string>;
  readonly isFoundUrl: (url: string) => boolean;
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
  readonly gotUntrustedFileText: boolean;
}

const turnTrust = (
  start: TurnStart,
  followsToolResults: boolean,
  earlierMessagesOfTurn: readonly ModelMessage[]
): TurnTrust => {
  let change = Option.none<TrustLevelChange>();
  let { sourceConnections, gotUntrustedFileText } = start;
  let foundUrls: readonly string[] = Option.match(start.ownerWords, {
    onNone: () => [],
    onSome: urlsInText,
  });
  const readToolResults = (results: readonly ToolResultOfTurn[]) => {
    gotUntrustedFileText ||= results.some(({ output }) =>
      holdsUntrustedFileText(output)
    );
    if (!followsToolResults) {
      return;
    }
    sourceConnections = mergedSourceConnections([
      sourceConnections,
      sourceConnectionsOfResults(results),
    ]);
    foundUrls = [...foundUrls, ...foundUrlsOfResults(results)];
    if (start.trustLevel === "owner" && Option.isNone(change)) {
      change = untrustedChangeOf(results);
    }
  };
  readToolResults(toolResultsOf(earlierMessagesOfTurn));
  return {
    current: () => (Option.isSome(change) ? "untrusted" : start.trustLevel),
    change: () => change,
    sourceConnections: () => (gotUntrustedFileText ? [] : sourceConnections),
    gotUntrustedFileText: () => gotUntrustedFileText,
    ownerWords: () => start.ownerWords,
    isFoundUrl: (url) => isFoundAmong(url, foundUrls),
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
      gotUntrustedFileText: false,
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
      gotUntrustedFileText: false,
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
  readonly gotUntrustedFileText?: boolean | undefined;
}

const startTrustLevelOf = ({
  trustLevel,
  historyTrustLevel,
  inputs,
  turnContext,
  listsUntrustedPendingApproval,
  ownerContext,
  gotUntrustedFileText,
}: TurnTrustSource): TrustLevel =>
  trustLevel === "owner" &&
  (historyTrustLevel === "untrusted" ||
    listsUntrustedPendingApproval === true ||
    gotUntrustedFileText === true ||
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
      gotUntrustedFileText:
        source.gotUntrustedFileText === true ||
        holdsUntrustedFileText([
          source.inputs,
          source.turnContext,
          source.ownerContext,
        ]),
    },
    true,
    earlierMessagesOfTurn
  );
