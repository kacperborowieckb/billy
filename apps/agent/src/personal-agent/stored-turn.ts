import type {
  AssistantContent,
  JSONValue,
  ModelMessage,
  ToolContent,
} from "ai";
import { Effect, Option } from "effect";

import { withdrawnStatus } from "../approval/approval-status.ts";
import {
  mergedSourceConnections,
  sourceConnectionsOfResults,
  toolResultsOf,
} from "../approval/source-connections.ts";
import type { StartTrust } from "../approval/start-trust.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { leastTrusted, trustLevelOfContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { Receipt } from "../receipt/receipt.ts";
import { Redactor } from "../tracing/redactor.ts";
import { approvalStatusRowOf } from "./approval-status-row.ts";
import {
  inputStubbed,
  trustedStepsLimited,
  StoredFormLimits,
  untrustedStepsStubbed,
} from "./conversation-stubs.ts";
import type { StoredFormLimitValues } from "./conversation-stubs.ts";
import { Conversation } from "./conversation.ts";
import type { ConversationRow } from "./conversation.ts";
import { receiptRowOf } from "./receipt-row.ts";
import type { RecordedTurnContext } from "./turn-context-records.ts";
import { withTurnContext } from "./turn-context.ts";
import { TurnProgress } from "./turn-progress.ts";
import { proposalsWithdrawnBy } from "./withdrawn-proposals.ts";

export type TurnEnding =
  | { readonly _tag: "Replied"; readonly text: string }
  | { readonly _tag: "Reacted" }
  | { readonly _tag: "Silent" }
  | { readonly _tag: "Unanswered" };

export const replied = (text: string): TurnEnding => ({
  _tag: "Replied",
  text,
});
export const reacted: TurnEnding = { _tag: "Reacted" };
export const silent: TurnEnding = { _tag: "Silent" };
export const unanswered: TurnEnding = { _tag: "Unanswered" };

type AssistantPart = Exclude<AssistantContent, string>[number];
type ToolPart = ToolContent[number];
type RecordedPart = AssistantPart | ToolPart;

const recordedPartKey = (part: RecordedPart) =>
  part.type === "tool-call" || part.type === "tool-result"
    ? `${part.type}:${part.toolCallId}`
    : undefined;

const recordedPartsOf = (recorded: readonly ModelMessage[]) => {
  const parts = new Map<string, RecordedPart>();
  for (const message of recorded) {
    if (
      (message.role === "assistant" || message.role === "tool") &&
      typeof message.content !== "string"
    ) {
      for (const part of message.content) {
        const key = recordedPartKey(part);
        if (key !== undefined) {
          parts.set(key, part);
        }
      }
    }
  }
  return parts;
};

const recordedPartOr = <Part extends RecordedPart>(
  parts: ReadonlyMap<string, RecordedPart>,
  part: Part
) => {
  const key = recordedPartKey(part);
  return (key === undefined ? undefined : parts.get(key)) ?? part;
};

export const withRecordedToolParts = (
  messages: readonly ModelMessage[],
  recorded: readonly ModelMessage[]
): readonly ModelMessage[] => {
  const parts = recordedPartsOf(recorded);
  return messages.map((message): ModelMessage => {
    if (message.role === "assistant" && typeof message.content !== "string") {
      return {
        ...message,
        content: message.content.map(
          (part) => recordedPartOr(parts, part) as AssistantPart
        ),
      };
    }
    if (message.role === "tool") {
      return {
        ...message,
        content: message.content.map(
          (part) => recordedPartOr(parts, part) as ToolPart
        ),
      };
    }
    return message;
  });
};

export interface FinishedTurn {
  readonly eventId: string;
  readonly recordedAs?: string | undefined;
  readonly turnContext?: string | undefined;
  readonly inputs: readonly ModelMessage[];
  readonly steps: readonly ModelMessage[];
  readonly ending: TurnEnding;
  readonly trustLevel: TrustLevel;
  readonly ownTrustLevel: TrustLevel;
}

export const sourceConnectionsOfRun = (
  recorded: RecordedTurnContext | undefined,
  steps: readonly ModelMessage[]
) =>
  mergedSourceConnections([
    recorded?.sourceConnections ?? [],
    sourceConnectionsOfResults(toolResultsOf(steps)),
  ]);

const endingRowsOf = (
  ending: TurnEnding,
  receipt: Option.Option<Receipt>,
  provenance: Pick<ConversationRow, "trustLevel" | "sourceConnections">
): readonly ConversationRow[] => {
  if (ending._tag !== "Replied") {
    return [];
  }
  const reply: ConversationRow = {
    kind: "reply",
    message: { role: "assistant", content: ending.text },
    ...provenance,
  };
  if (Option.isNone(receipt)) {
    return [reply];
  }
  const receiptRow = receiptRowOf(receipt.value);
  return ending.text.trim().length === 0 ? [receiptRow] : [reply, receiptRow];
};

const ownerTrustRowsOf = (
  kind: "input" | "step",
  messages: readonly ModelMessage[]
): readonly ConversationRow[] =>
  messages.map((message) => ({
    kind,
    message,
    trustLevel: "owner",
    sourceConnections: [],
  }));

interface StoredForm {
  readonly rows: readonly ConversationRow[];
  readonly withStub: boolean;
}

export interface StoredFormRules {
  readonly redactor: Redactor["Service"];
  readonly limits: StoredFormLimitValues;
  readonly mcpCatalog: McpCatalog;
}

export interface TurnInConversation extends FinishedTurn {
  readonly uncompactedTrustLevel: TrustLevel;
  readonly recordedStart: StartTrust;
  readonly recordedContext: RecordedTurnContext | undefined;
  readonly receipt?: Option.Option<Receipt>;
  readonly storedToolInputs?: ReadonlyMap<string, JSONValue>;
}

const recordedStartTrustLevelOf = ({ startReason }: StartTrust): TrustLevel =>
  Option.isSome(startReason) ? "untrusted" : "owner";

export const recordedOwnTrustLevelOf = (
  start: StartTrust,
  recorded: RecordedTurnContext | undefined
): TrustLevel =>
  Option.isNone(start.startReason)
    ? trustLevelOfContent(recorded?.text)
    : start.ownTrustLevel;

const storedFormWithStubsOf = Effect.fnUntraced(function* storedFormWithStubsOf(
  {
    eventId,
    turnContext,
    inputs,
    steps,
    ending,
    trustLevel: runTrustLevel,
    ownTrustLevel,
    uncompactedTrustLevel,
    recordedStart,
    recordedContext,
    receipt = Option.none(),
    storedToolInputs = new Map(),
  }: TurnInConversation,
  { redactor, limits, mcpCatalog }: StoredFormRules
) {
  if (ending._tag === "Unanswered" && steps.length === 0) {
    return { rows: [], withStub: false } satisfies StoredForm;
  }
  const sentInputs = withTurnContext(turnContext, inputs).map((input) =>
    redactor.redactMessage(input)
  );
  const trustLevel = leastTrusted([
    runTrustLevel,
    uncompactedTrustLevel,
    trustLevelOfContent([sentInputs, steps]),
    recordedStartTrustLevelOf(recordedStart),
  ]);
  const replyTrustLevel = leastTrusted([
    ownTrustLevel,
    recordedOwnTrustLevelOf(recordedStart, recordedContext),
    trustLevelOfContent([inputs, steps]),
  ]);
  const source = { turnEventId: eventId, mcpCatalog };
  const storedInputs =
    trustLevel === "untrusted" ? sentInputs.map(inputStubbed) : sentInputs;
  const storedSteps =
    trustLevel === "untrusted"
      ? yield* untrustedStepsStubbed(steps, {
          source,
          limits,
          storedInputs: storedToolInputs,
        })
      : trustedStepsLimited(steps, limits, source);
  return {
    rows: [
      ...ownerTrustRowsOf("input", storedInputs),
      ...ownerTrustRowsOf("step", storedSteps),
      ...endingRowsOf(ending, receipt, {
        trustLevel: replyTrustLevel,
        sourceConnections: sourceConnectionsOfRun(recordedContext, steps),
      }),
    ],
    withStub:
      JSON.stringify([storedInputs, storedSteps]) !==
      JSON.stringify([sentInputs, steps]),
  } satisfies StoredForm;
});

export const storedFormOf = (
  turn: TurnInConversation,
  rules: StoredFormRules
) => storedFormWithStubsOf(turn, rules).pipe(Effect.map((form) => form.rows));

export const storeFinishedTurn = Effect.fnUntraced(function* storeFinishedTurn(
  turn: FinishedTurn
) {
  const conversation = yield* Conversation;
  const progress = yield* TurnProgress;
  const recordedContext = yield* progress.turnContextFor(turn.eventId);
  const { rows, withStub } = yield* storedFormWithStubsOf(
    {
      ...turn,
      uncompactedTrustLevel: yield* conversation.uncompactedTrustLevel,
      recordedStart: yield* progress.turnStartFor(turn.eventId),
      recordedContext,
      receipt: yield* progress.receiptFor(turn.eventId),
      storedToolInputs: yield* progress.storedInputsFor(turn.eventId),
    },
    {
      redactor: yield* Redactor,
      limits: yield* StoredFormLimits,
      mcpCatalog: (yield* McpConnections).catalog,
    }
  );
  if (rows.length > 0) {
    const withdrawn = yield* proposalsWithdrawnBy(turn.eventId);
    yield* conversation.append({
      eventId: turn.eventId,
      recordedAs: turn.recordedAs,
      rows: [
        ...rows,
        ...withdrawn.map((approval) =>
          approvalStatusRowOf(approval, withdrawnStatus)
        ),
      ],
      storedWithStub: withStub,
    });
  }
});
