import { Effect } from "effect";

import {
  mergedSourceConnections,
  sourceConnectionsOfRows,
} from "../approval/source-connections.ts";
import { carriedStart, ownerStart } from "../approval/start-trust.ts";
import type { StartTrust } from "../approval/start-trust.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { leastTrusted, trustLevelOfParts } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import { ownerCurrentTimeText } from "../time/owner-current-time.ts";
import { Conversation } from "./conversation.ts";
import { recentChatSection } from "./recent-chat-section.ts";
import type { RecordedTurnContext } from "./turn-context-records.ts";
import { runBlock } from "./turn-context.ts";
import { TurnProgress } from "./turn-progress.ts";

export const newRunBlock = Effect.fnUntraced(function* newRunBlock(
  behavior: BehaviorConfig,
  situation: readonly string[],
  situationSources: readonly string[]
) {
  const conversation = yield* Conversation;
  const recentChat = yield* conversation.recentTextRows(
    behavior.sideSessionRecentChatMessages
  );
  return {
    text: runBlock(yield* ownerCurrentTimeText(behavior), [
      recentChatSection(recentChat),
      ...situation,
    ]),
    sourceConnections: mergedSourceConnections([
      sourceConnectionsOfRows(recentChat),
      situationSources,
    ]),
    start:
      trustLevelOfParts(recentChat) === "untrusted"
        ? carriedStart("carried_row")
        : ownerStart,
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
    yield* progress.recordTurnContext(eventId, block, built.start);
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
