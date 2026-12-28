import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import { approvalLineOf } from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { sourceConnectionsOfRows } from "../approval/source-connections.ts";
import { carriedReasonsOfStart } from "../approval/start-trust.ts";
import type { CarriedStartReason } from "../approval/start-trust.ts";
import { briefJobChangesTextForModel } from "../background-job/untold-job-changes.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { briefGoalsTextForModel } from "../goal-plan/brief-goals.ts";
import { Journal } from "../journal/journal.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { FollowUpHabits } from "../night-review/follow-up-habits.ts";
import {
  leastTrusted,
  trustLevelOfContent,
  trustLevelOfParts,
} from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import { onboardingConversationSection } from "../onboarding/onboarding-sections.ts";
import {
  pendingConversationTopicsOf,
  readOnboardingFacts,
} from "../onboarding/onboarding-state.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { Profile } from "../profile/profile.ts";
import { briefSkippedRemindersTextForModel } from "../reminder-check/brief-skipped-reminders.ts";
import { Routines } from "../routine/routines.ts";
import { Schedules } from "../schedule/schedules.ts";
import {
  ownerCurrentTimeText,
  ownerTimeZone,
} from "../time/owner-current-time.ts";
import { Conversation } from "./conversation.ts";
import type { StoredConversationRow } from "./conversation.ts";
import { historyWithoutReasoning } from "./history-without-reasoning.ts";
import {
  identityWithOfferWhenDue,
  identityWithoutOffer,
} from "./owner-identity.ts";
import { receiptRowOf } from "./receipt-row.ts";
import { conversationTools, sideSessionTools } from "./session-tools.ts";
import { keptRunBlockOr, newRunBlock } from "./side-session-run-block.ts";
import type { QuotedChat } from "./side-session-run-block.ts";
import type { SideSessionTools } from "./side-session-tools.ts";
import {
  recordedOwnTrustLevelOf,
  sourceConnectionsOfRun,
  storeFinishedTurn,
} from "./stored-turn.ts";
import type { FinishedTurn } from "./stored-turn.ts";
import { ownerContextBlock, systemPrompt } from "./system-prompt.ts";
import type { OwnerContextParts } from "./system-prompt.ts";
import { turnContextBlock, withTurnContext } from "./turn-context.ts";
import { TurnProgress } from "./turn-progress.ts";
import { writeBackMessageOf } from "./write-back.ts";
import type { WriteBackMarker } from "./write-back.ts";

interface SessionRequestInput {
  readonly eventId: string;
  readonly behavior: BehaviorConfig;
  readonly tools: AgentTools;
  readonly instructions: readonly string[];
  readonly situation: readonly string[];
  readonly situationSources?: readonly string[] | undefined;
  readonly inputs: readonly ModelMessage[];
  readonly earlier: readonly ModelMessage[];
  readonly trustLevel: TrustLevel;
}

interface SessionRequestParts {
  readonly system: string;
  readonly turnContext: string;
  readonly ownerContext: ModelMessage;
  readonly rows: readonly StoredConversationRow[];
  readonly historyTrustLevel: TrustLevel;
  readonly carriedHistory: readonly CarriedStartReason[];
  readonly historyOwnTrustLevel?: TrustLevel;
  readonly requestSourceConnections: readonly string[];
  readonly tail: readonly ModelMessage[];
}

export interface SessionRequest extends SessionRequestParts {
  readonly messages: readonly ModelMessage[];
}

const sessionRequestOf = (parts: SessionRequestParts): SessionRequest => ({
  ...parts,
  messages: [
    parts.ownerContext,
    ...historyWithoutReasoning([
      ...parts.rows.map((row) => row.message),
      ...parts.tail,
    ]),
  ],
});

const onboardingSectionOf = Effect.fnUntraced(function* onboardingSectionOf(
  behavior: BehaviorConfig
) {
  const facts = yield* readOnboardingFacts({
    journal: yield* Journal,
    preferences: yield* OwnerPreferences,
    schedules: yield* Schedules,
    defaultQuietHours: behavior.quietHours,
  });
  return onboardingConversationSection(pendingConversationTopicsOf(facts));
});

type OwnerContextOfTurnKind = Pick<
  OwnerContextParts,
  "identity" | "onboarding" | "outsideRoutineText"
>;

export const ownerContextOf = Effect.fnUntraced(function* ownerContextOf(
  behavior: BehaviorConfig,
  parts: OwnerContextOfTurnKind
) {
  const profile = yield* Profile;
  const connections = yield* McpConnections;
  return ownerContextBlock({
    ...parts,
    routines: yield* (yield* Routines).list,
    followUpHabits: yield* (yield* FollowUpHabits).active,
    profile: yield* profile.read,
    timeZone: yield* ownerTimeZone(behavior),
    mcpConnections: {
      catalog: connections.catalog,
      isSetUp: connections.isSetUp,
      states: yield* connections.states,
    },
  });
});

const carriedHistoryOf = (
  rows: readonly StoredConversationRow[]
): readonly CarriedStartReason[] => {
  const untrusted = rows.filter(({ trustLevel }) => trustLevel === "untrusted");
  return [
    ...(untrusted.some(({ kind }) => kind !== "summary")
      ? (["carried_row"] as const)
      : []),
    ...(untrusted.some(({ kind }) => kind === "summary")
      ? (["carried_summary"] as const)
      : []),
  ];
};

const conversationRequest = Effect.fnUntraced(function* conversationRequest({
  eventId,
  behavior,
  tools,
  instructions,
  situation,
  inputs,
  earlier,
  trustLevel,
}: SessionRequestInput) {
  const conversation = yield* Conversation;
  const rows = yield* conversation.uncompactedRows;
  const ownerContext = yield* ownerContextOf(behavior, {
    identity: yield* identityWithOfferWhenDue,
    onboarding: yield* onboardingSectionOf(behavior),
  });
  const turnContext = turnContextBlock(
    yield* ownerCurrentTimeText(behavior),
    situation
  );
  const requestSourceConnections = sourceConnectionsOfRows(rows);
  yield* (yield* TurnProgress).recordTurnContext(eventId, {
    text: turnContext,
    sourceConnections: requestSourceConnections,
    startTrustLevel: trustLevel,
  });
  return sessionRequestOf({
    system: systemPrompt({ behavior, tools, instructions }),
    turnContext,
    ownerContext,
    rows,
    historyTrustLevel: trustLevelOfParts(rows),
    carriedHistory: carriedHistoryOf(rows),
    requestSourceConnections,
    tail: [...withTurnContext(turnContext, inputs), ...earlier],
  });
});

const sideSessionRequestWith = (
  quotedChat: QuotedChat
): typeof conversationRequest =>
  Effect.fnUntraced(function* sideSessionRequest({
    eventId,
    behavior,
    tools,
    instructions,
    situation,
    situationSources = [],
    inputs,
    earlier,
    trustLevel,
  }: SessionRequestInput) {
    const ownerContext = yield* ownerContextOf(behavior, {
      identity: yield* identityWithoutOffer,
      onboarding: [],
      outsideRoutineText:
        quotedChat === "every_message" ? "marked" : "left_out",
    });
    const block = yield* keptRunBlockOr(
      eventId,
      trustLevel,
      newRunBlock({ behavior, situation, situationSources, quotedChat })
    );
    return sessionRequestOf({
      system: systemPrompt({ behavior, tools, instructions }),
      turnContext: block.text,
      ownerContext,
      rows: [],
      historyTrustLevel: block.startTrustLevel,
      carriedHistory: carriedReasonsOfStart(block.start),
      historyOwnTrustLevel: block.start.ownTrustLevel,
      requestSourceConnections: block.sourceConnections,
      tail: [...withTurnContext(block.text, inputs), ...earlier],
    });
  });

interface SentRun {
  readonly run: SideSessionRun;
  readonly eventId: string;
  readonly recordedAs?: string | undefined;
  readonly inputs: readonly ModelMessage[];
  readonly steps: readonly ModelMessage[];
  readonly text: string;
  readonly ownTrustLevel: TrustLevel;
}

const waitingProposalsOf = Effect.fnUntraced(function* waitingProposalsOf(
  runEventId: string
) {
  const pendingApprovals = yield* PendingApprovals;
  const drafted = yield* pendingApprovals.forTurn(runEventId);
  return drafted.filter(({ state }) => state === "pending");
});

interface SideSessionRun {
  readonly toolsFor: SideSessionTools;
  readonly marker: WriteBackMarker;
  readonly promptTrustLevel: TrustLevel;
  readonly quotedChat?: QuotedChat;
}

const appendWriteBack = Effect.fnUntraced(function* appendWriteBack({
  run,
  eventId,
  recordedAs,
  inputs,
  steps,
  text,
  ownTrustLevel,
}: SentRun) {
  const conversation = yield* Conversation;
  const progress = yield* TurnProgress;
  const recordedContext = yield* progress.turnContextFor(eventId);
  const recordedStart = yield* progress.turnStartFor(eventId);
  const receipt = yield* progress.receiptFor(eventId);
  const proposals = yield* waitingProposalsOf(eventId);
  const goals = yield* briefGoalsTextForModel(eventId);
  yield* conversation.append({
    eventId,
    recordedAs,
    rows: [
      {
        kind: "write_back",
        message: writeBackMessageOf({
          marker: run.marker,
          text,
          steps,
          tools: yield* run.toolsFor(eventId),
          proposedApprovalLines: proposals.map(approvalLineOf),
          receipt,
          codeLines: [
            ...(yield* briefJobChangesTextForModel(eventId)),
            ...(yield* briefSkippedRemindersTextForModel(eventId)),
            ...goals.lines,
          ],
        }),
        trustLevel: leastTrusted([
          ownTrustLevel,
          run.promptTrustLevel,
          recordedContext?.startTrustLevel ?? "owner",
          recordedOwnTrustLevelOf(recordedStart, recordedContext),
          trustLevelOfParts(proposals),
          goals.trustLevel,
          trustLevelOfContent([inputs, steps, text]),
        ]),
        sourceConnections: sourceConnectionsOfRun(recordedContext, steps),
      },
    ],
  });
});

const writeBackOf = (
  run: SideSessionRun,
  { eventId, inputs, steps, ending, ownTrustLevel }: FinishedTurn
) =>
  ending._tag === "Replied"
    ? appendWriteBack({
        run,
        eventId,
        inputs,
        steps,
        text: ending.text,
        ownTrustLevel,
      })
    : Effect.void;

const failureNoticeWriteBackOf = Effect.fnUntraced(
  function* failureNoticeWriteBackOf(
    run: SideSessionRun,
    eventId: string,
    text: string
  ) {
    const progress = yield* TurnProgress;
    yield* appendWriteBack({
      run,
      eventId,
      recordedAs: `${eventId}:failure-notice`,
      inputs: [],
      steps: yield* progress.completedFor(eventId),
      text,
      ownTrustLevel: "owner",
    });
  }
);

const failureNoticeReceiptOf = Effect.fnUntraced(
  function* failureNoticeReceiptOf(eventId: string) {
    const conversation = yield* Conversation;
    const receipt = yield* (yield* TurnProgress).receiptFor(eventId);
    if (Option.isSome(receipt)) {
      yield* conversation.append({
        eventId,
        recordedAs: `${eventId}:failure-notice`,
        rows: [receiptRowOf(receipt.value)],
      });
    }
  }
);

type FailureNoticeMemory =
  | ReturnType<typeof failureNoticeReceiptOf>
  | ReturnType<typeof failureNoticeWriteBackOf>;

type Commit =
  | ReturnType<typeof storeFinishedTurn>
  | ReturnType<typeof writeBackOf>;

export interface TurnSession {
  readonly kind: "MainConversation" | "SideSession";
  readonly offeredTools: typeof conversationTools;
  readonly request: typeof conversationRequest;
  readonly commit: (
    turn: FinishedTurn
  ) => Effect.Effect<void, Effect.Error<Commit>, Effect.Services<Commit>>;
  readonly rememberFailureNotice: (
    eventId: string,
    text: string
  ) => Effect.Effect<
    void,
    Effect.Error<FailureNoticeMemory>,
    Effect.Services<FailureNoticeMemory>
  >;
}

export const mainConversation: TurnSession = {
  kind: "MainConversation",
  offeredTools: conversationTools,
  request: conversationRequest,
  commit: storeFinishedTurn,
  rememberFailureNotice: failureNoticeReceiptOf,
};

export interface SideSession extends TurnSession {
  readonly toolsFor: SideSessionTools;
}

export const sideSession = (run: SideSessionRun): SideSession => ({
  toolsFor: run.toolsFor,
  kind: "SideSession",
  offeredTools: sideSessionTools,
  request: sideSessionRequestWith(run.quotedChat ?? "every_message"),
  commit: (turn) => writeBackOf(run, turn),
  rememberFailureNotice: (eventId, text) =>
    failureNoticeWriteBackOf(run, eventId, text),
});
