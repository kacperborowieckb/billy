import { DateTime, Effect } from "effect";

import { Notes } from "../src/notes/notes.ts";
import { OwnerChannelConversation } from "../src/personal-agent/owner-channel-conversation.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import type {
  BackgroundRunRequest,
  BackgroundRunResponse,
} from "./eval-contract.ts";
import { seedEventId } from "./owner-state.ts";
import { moveQuietHoursAwayFromNow } from "./quiet-hours-away.ts";

const followedOpenLoops = 20;

const knowOwnerConversation = Effect.fnUntraced(function* knowOwnerConversation(
  conversationId: string
) {
  const conversation = yield* OwnerChannelConversation;
  if ((yield* conversation.of("telegram")) !== undefined) {
    return;
  }
  yield* conversation.remember({
    _tag: "OwnerMessage",
    channel: "telegram",
    channelUpdateId: seedEventId,
    conversationId,
    channelMessageId: seedEventId,
    text: seedEventId,
    sentAt: DateTime.formatIso(
      DateTime.subtract(yield* DateTime.now, { days: 1 })
    ),
  });
});

const openLoopIds = Effect.gen(function* openLoopIdsEffect() {
  const notes = yield* Notes;
  const open = yield* notes.listOpenLoops({
    offset: 0,
    limit: followedOpenLoops,
  });
  return open.notes.map(({ noteId }) => noteId);
});

export const startBackgroundRun = Effect.fnUntraced(
  function* startBackgroundRun({
    conversationId,
    run,
    prompt,
  }: BackgroundRunRequest) {
    const schedules = yield* Schedules;
    yield* knowOwnerConversation(conversationId);
    const followUp = run === "follow_up";
    if (followUp) {
      yield* moveQuietHoursAwayFromNow(seedEventId);
    }
    const dueAt = yield* DateTime.now;
    const { schedule } = yield* schedules.set({
      action: { _tag: "RunPrompt", prompt },
      setBy: followUp ? "agent" : "owner",
      dueAt,
      openLoopIds: followUp ? yield* openLoopIds : [],
      sourceEventId: `${seedEventId}-run-${DateTime.formatIso(dueAt)}`,
    });
    return {
      scheduleId: schedule.scheduleId,
    } satisfies BackgroundRunResponse;
  }
);
