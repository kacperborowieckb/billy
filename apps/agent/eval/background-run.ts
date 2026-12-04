import { DateTime, Effect } from "effect";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Notes } from "../src/notes/notes.ts";
import { OwnerChannelConversation } from "../src/personal-agent/owner-channel-conversation.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import type {
  BackgroundRunRequest,
  BackgroundRunResponse,
} from "./eval-contract.ts";
import { localClockTimeOf, ownerZone } from "./owner-clock.ts";
import { seedEventId } from "./owner-state.ts";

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

const moveQuietHoursAwayFromNow = Effect.gen(
  function* moveQuietHoursAwayFromNowEffect() {
    const preferences = yield* OwnerPreferences;
    const now = yield* DateTime.now;
    const timeZone = yield* ownerZone;
    const hoursFromNow = (hours: number) =>
      localClockTimeOf(DateTime.add(now, { hours }), timeZone);
    yield* preferences.setQuietHours(
      { start: hoursFromNow(12), end: hoursFromNow(13) },
      defaultBehaviorConfig.quietHours,
      seedEventId
    );
  }
);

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
      yield* moveQuietHoursAwayFromNow;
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
