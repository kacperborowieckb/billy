import { Effect } from "effect";

import {
  mergedSourceConnections,
  sourceConnectionsOfRows,
} from "../approval/source-connections.ts";
import {
  carriedStart,
  ownOutsideTextStart,
  ownerStart,
} from "../approval/start-trust.ts";
import type { StartTrust } from "../approval/start-trust.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { holdsUntrustedFileText } from "../file/file-text.ts";
import {
  holdsUntrustedContent,
  leastTrusted,
  trustLevelOfParts,
} from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import { ownerCurrentTimeText } from "../time/owner-current-time.ts";
import { Conversation } from "./conversation.ts";
import type { ConversationRow } from "./conversation.ts";
import { recentChatSection } from "./recent-chat-section.ts";
import type { RecordedTurnContext } from "./turn-context-records.ts";
import { runBlock } from "./turn-context.ts";
import { TurnProgress } from "./turn-progress.ts";

const recentChatStartOf = (
  recentChat: readonly ConversationRow[]
): StartTrust => {
  const ownerRows = recentChat.filter(
    ({ trustLevel }) => trustLevel === "owner"
  );
  if (holdsUntrustedContent(recentChatSection(ownerRows))) {
    return ownOutsideTextStart;
  }
  return trustLevelOfParts(recentChat) === "untrusted"
    ? carriedStart("carried_row")
    : ownerStart;
};

const holdsNoOutsideText = ({ trustLevel, message }: ConversationRow) =>
  trustLevel === "owner" &&
  !holdsUntrustedContent(message) &&
  !holdsUntrustedFileText(message);

export type QuotedChat = "every_message" | "no_outside_text";

interface RunBlockParts {
  readonly behavior: BehaviorConfig;
  readonly situation: readonly string[];
  readonly situationSources: readonly string[];
  readonly quotedChat: QuotedChat;
}

export const newRunBlock = Effect.fnUntraced(function* newRunBlock({
  behavior,
  situation,
  situationSources,
  quotedChat,
}: RunBlockParts) {
  const conversation = yield* Conversation;
  const recentRows = yield* conversation.recentTextRows(
    behavior.sideSessionRecentChatMessages
  );
  const recentChat =
    quotedChat === "every_message"
      ? recentRows
      : recentRows.filter(holdsNoOutsideText);
  return {
    text: runBlock(yield* ownerCurrentTimeText(behavior), [
      recentChatSection(recentChat),
      ...situation,
    ]),
    sourceConnections: mergedSourceConnections([
      sourceConnectionsOfRows(recentChat),
      situationSources,
    ]),
    start: recentChatStartOf(recentChat),
  };
});

interface RunBlock extends Omit<RecordedTurnContext, "startTrustLevel"> {
  readonly start: StartTrust;
}

export const keptRunBlockOr = Effect.fnUntraced(function* keptRunBlockOr<
  Failure,
  Requirements,
>(
  eventId: string,
  trustLevel: TrustLevel,
  build: Effect.Effect<RunBlock, Failure, Requirements>
) {
  const progress = yield* TurnProgress;
  const recorded = yield* progress.turnContextFor(eventId);
  if (recorded === undefined) {
    const built = yield* build;
    const block = { ...built, startTrustLevel: trustLevel };
    yield* progress.recordTurnContext(eventId, block);
    return block;
  }
  const kept = {
    ...recorded,
    startTrustLevel: leastTrusted([recorded.startTrustLevel, trustLevel]),
    start: yield* progress.turnStartFor(eventId),
  };
  if (kept.startTrustLevel !== recorded.startTrustLevel) {
    yield* progress.recordTurnContext(eventId, kept);
  }
  return kept;
});
