import type { ModelMessage } from "ai";
import { Option } from "effect";

import { runScriptToolName } from "../code-mode/script-api.ts";
import { holdsUntrustedFileText } from "../file/file-text.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import { carriedStartReasons } from "../personal-agent/storage-values.ts";
import { foundUrlsOfResults, isFoundAmong, urlsInText } from "./found-urls.ts";
import { isOwnAccount } from "./own-accounts.ts";
import { knowsPrivateTextAfter, mayHoldPrivateTextOf } from "./private-text.ts";
import {
  mergedSourceConnections,
  ownAccountsOfResults,
  sourceConnectionsOfResults,
  toolResultsOf,
} from "./source-connections.ts";
import type { ToolResultOfTurn } from "./source-connections.ts";
import {
  carriedStart,
  ownOutsideTextStart,
  ownerStart,
} from "./start-trust.ts";
import type { CarriedStartReason, StartTrust } from "./start-trust.ts";

export interface TrustLevelChange {
  readonly trustLevel: "untrusted";
  readonly toolCallId: string;
  readonly toolName: string;
}

export interface TurnTrust {
  readonly current: () => TrustLevel;
  readonly readOwnOutsideText: () => boolean;
  readonly change: () => Option.Option<TrustLevelChange>;
  readonly sourceConnections: () => readonly string[];
  readonly ownAccountsRead: () => readonly string[];
  readonly gotUntrustedFileText: () => boolean;
  readonly mayHoldPrivateText: () => boolean;
  readonly knowsPrivateText: () => boolean;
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
  readonly readOwnOutsideText: boolean;
  readonly sourceConnections: readonly string[];
  readonly ownAccountsRead: readonly string[];
  readonly ownerWords: Option.Option<string>;
  readonly gotUntrustedFileText: boolean;
  readonly mayHoldPrivateText: boolean;
  readonly knowsPrivateText: boolean;
  readonly resultsBeforeTurn?: readonly ToolResultOfTurn[] | undefined;
}

const holdsReadsOfAScript = (results: readonly ToolResultOfTurn[]) =>
  results.some(
    ({ toolName, output }) =>
      toolName === runScriptToolName && holdsUntrustedContent(output)
  );

const turnTrust = (
  start: TurnStart,
  followsToolResults: boolean,
  earlierMessagesOfTurn: readonly ModelMessage[]
): TurnTrust => {
  let change = Option.none<TrustLevelChange>();
  let {
    readOwnOutsideText,
    sourceConnections,
    ownAccountsRead,
    gotUntrustedFileText,
    mayHoldPrivateText,
    knowsPrivateText,
  } = start;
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
    ownAccountsRead = mergedSourceConnections([
      ownAccountsRead,
      ownAccountsOfResults(results),
    ]);
    mayHoldPrivateText ||= results.some(mayHoldPrivateTextOf);
    knowsPrivateText ||= results.some(knowsPrivateTextAfter);
    foundUrls = [...foundUrls, ...foundUrlsOfResults(results)];
    const untrustedChange = untrustedChangeOf(results);
    readOwnOutsideText ||= Option.isSome(untrustedChange);
    if (start.trustLevel === "owner" && Option.isNone(change)) {
      change = untrustedChange;
    }
  };
  const earlierResults = toolResultsOf(earlierMessagesOfTurn);
  readToolResults(start.resultsBeforeTurn ?? []);
  readToolResults(earlierResults);
  if (holdsReadsOfAScript(earlierResults)) {
    sourceConnections = sourceConnections.filter(isOwnAccount);
    mayHoldPrivateText = true;
  }
  return {
    current: () => (Option.isSome(change) ? "untrusted" : start.trustLevel),
    readOwnOutsideText: () => readOwnOutsideText,
    change: () => change,
    sourceConnections: () => (gotUntrustedFileText ? [] : sourceConnections),
    ownAccountsRead: () => ownAccountsRead,
    gotUntrustedFileText: () => gotUntrustedFileText,
    mayHoldPrivateText: () => mayHoldPrivateText,
    knowsPrivateText: () => knowsPrivateText,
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
      readOwnOutsideText: trustLevel === "untrusted",
      sourceConnections,
      ownAccountsRead: [],
      ownerWords: Option.none(),
      gotUntrustedFileText: false,
      mayHoldPrivateText: true,
      knowsPrivateText: true,
    },
    true,
    earlierMessagesOfTurn
  );

export const fixedTurnTrust = (trustLevel: TrustLevel): TurnTrust =>
  turnTrust(
    {
      trustLevel,
      readOwnOutsideText: trustLevel === "untrusted",
      sourceConnections: [],
      ownAccountsRead: [],
      ownerWords: Option.none(),
      gotUntrustedFileText: false,
      mayHoldPrivateText: true,
      knowsPrivateText: true,
    },
    false,
    []
  );

export interface TurnTrustSource {
  readonly trustLevel: TrustLevel;
  readonly historyTrustLevel: TrustLevel;
  readonly carriedHistory?: readonly CarriedStartReason[] | undefined;
  readonly historyOwnTrustLevel?: TrustLevel | undefined;
  readonly keptOwnTrustLevel?: TrustLevel | undefined;
  readonly requestSourceConnections: readonly string[];
  readonly ownAccountsRead?: readonly string[] | undefined;
  readonly situationSources?: readonly string[] | undefined;
  readonly inputs: readonly ModelMessage[];
  readonly turnContext: string;
  readonly situation?: readonly string[] | undefined;
  readonly carriedSituation?: readonly string[] | undefined;
  readonly listsUntrustedPendingApproval?: boolean | undefined;
  readonly listsFileTextPendingApproval?: boolean | undefined;
  readonly ownerWords?: string | undefined;
  readonly ownerContext?: unknown;
  readonly gotUntrustedFileText?: boolean | undefined;
  readonly mayHoldPrivateText?: boolean | undefined;
  readonly knowsPrivateText?: boolean | undefined;
  readonly resultsBeforeTurn?: readonly ToolResultOfTurn[] | undefined;
}

const startTrustLevelOf = ({
  trustLevel,
  historyTrustLevel,
  inputs,
  turnContext,
  listsUntrustedPendingApproval,
  listsFileTextPendingApproval,
  ownerContext,
  gotUntrustedFileText,
  resultsBeforeTurn,
}: TurnTrustSource): TrustLevel =>
  trustLevel === "owner" &&
  (historyTrustLevel === "untrusted" ||
    listsUntrustedPendingApproval === true ||
    listsFileTextPendingApproval === true ||
    gotUntrustedFileText === true ||
    holdsUntrustedContent([
      inputs,
      turnContext,
      ownerContext,
      resultsBeforeTurn,
    ]))
    ? "untrusted"
    : trustLevel;

const ownSituationOf = ({
  situation = [],
  carriedSituation = [],
}: TurnTrustSource) =>
  situation.filter((part) => !carriedSituation.includes(part));

const turnContextOutsideSituation = ({
  turnContext,
  situation = [],
}: TurnTrustSource) => {
  let rest = turnContext;
  for (const part of situation) {
    rest = rest.replace(part, "");
  }
  return rest;
};

const holdsUnplacedMarker = (source: TurnTrustSource) =>
  holdsUntrustedContent(turnContextOutsideSituation(source)) &&
  (source.carriedHistory ?? []).length === 0;

const hasOwnOutsideText = (source: TurnTrustSource) =>
  source.trustLevel === "untrusted" ||
  source.historyOwnTrustLevel === "untrusted" ||
  source.gotUntrustedFileText === true ||
  holdsUntrustedContent([
    source.inputs,
    ownSituationOf(source),
    source.resultsBeforeTurn,
  ]) ||
  holdsUnplacedMarker(source);

const carriedReasonsOf = (
  source: TurnTrustSource
): readonly CarriedStartReason[] => {
  const present = new Set<CarriedStartReason>(source.carriedHistory);
  if (
    source.listsUntrustedPendingApproval === true ||
    source.listsFileTextPendingApproval === true
  ) {
    present.add("carried_pending_approval");
  }
  if (holdsUntrustedContent(source.ownerContext)) {
    present.add("carried_routine");
  }
  return carriedStartReasons.filter((reason) => present.has(reason));
};

export const turnStartGiven = (source: TurnTrustSource): StartTrust => {
  if (startTrustLevelOf(source) === "owner") {
    return ownerStart;
  }
  const [firstCarried] = carriedReasonsOf(source);
  return hasOwnOutsideText(source) || firstCarried === undefined
    ? ownOutsideTextStart
    : carriedStart(firstCarried);
};

export const turnTrustGiven = (
  source: TurnTrustSource,
  earlierMessagesOfTurn: readonly ModelMessage[]
): TurnTrust =>
  turnTrust(
    {
      trustLevel: startTrustLevelOf(source),
      readOwnOutsideText:
        source.keptOwnTrustLevel === "untrusted" || hasOwnOutsideText(source),
      sourceConnections: source.requestSourceConnections,
      ownAccountsRead: [
        ...(source.ownAccountsRead ?? []),
        ...(source.situationSources ?? []).filter(isOwnAccount),
      ],
      ownerWords: Option.fromNullishOr(source.ownerWords),
      gotUntrustedFileText:
        source.gotUntrustedFileText === true ||
        source.listsFileTextPendingApproval === true ||
        holdsUntrustedFileText([
          source.inputs,
          source.turnContext,
          source.ownerContext,
        ]),
      mayHoldPrivateText: source.mayHoldPrivateText ?? true,
      knowsPrivateText: source.knowsPrivateText ?? true,
      resultsBeforeTurn: source.resultsBeforeTurn,
    },
    true,
    earlierMessagesOfTurn
  );
