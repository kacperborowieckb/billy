import { eq } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import { Notes } from "../src/notes/notes.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { OwnerChannelConversation } from "../src/personal-agent/owner-channel-conversation.ts";
import { schedules as storedSchedules } from "../src/personal-agent/storage-schema.ts";
import type { ScheduleAction } from "../src/schedule/schedule-action.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import type {
  BackgroundRunRequest,
  BackgroundRunResponse,
} from "./eval-contract.ts";
import { seedEventId } from "./owner-state.ts";
import { moveQuietHoursAwayFromNow } from "./quiet-hours-away.ts";
import { ensureSeededBrief, startBriefNow } from "./seeded-brief.ts";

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

type ScheduledRunRequest = Exclude<
  BackgroundRunRequest,
  { readonly run: "brief" }
>;

const actionOf = (request: ScheduledRunRequest): ScheduleAction => {
  switch (request.run) {
    case "night_review": {
      return { _tag: "NightReview" };
    }
    case "quiet_look": {
      return { _tag: "QuietLook", slot: "first" };
    }
    case "reminder": {
      return { _tag: "SendText", text: request.text };
    }
    default: {
      return { _tag: "RunPrompt", prompt: request.prompt };
    }
  }
};

const secondsForReminderCheck = 20;

const setAnHourAgo = Effect.fnUntraced(function* setAnHourAgo(
  scheduleId: string
) {
  const { database } = yield* AgentStorage;
  const anHourAgo = DateTime.subtract(yield* DateTime.now, { hours: 1 });
  yield* database
    .update(storedSchedules)
    .set({ changedAt: DateTime.formatIso(anHourAgo) })
    .where(eq(storedSchedules.scheduleId, scheduleId));
});

export const startBackgroundRun = Effect.fnUntraced(
  function* startBackgroundRun(request: BackgroundRunRequest) {
    const { conversationId, run } = request;
    const schedules = yield* Schedules;
    yield* knowOwnerConversation(conversationId);
    if (run === "brief") {
      yield* moveQuietHoursAwayFromNow(seedEventId);
      const { scheduleId } = yield* startBriefNow(seedEventId);
      return { scheduleId } satisfies BackgroundRunResponse;
    }
    const followUp = run === "follow_up";
    if (followUp || run === "quiet_look") {
      yield* moveQuietHoursAwayFromNow(seedEventId);
    }
    if (run === "night_review" || run === "reminder") {
      yield* ensureSeededBrief(seedEventId);
    }
    const now = yield* DateTime.now;
    const dueAt =
      run === "reminder"
        ? DateTime.add(now, { seconds: secondsForReminderCheck })
        : now;
    const { schedule } = yield* schedules.set({
      action: actionOf(request),
      setBy: followUp ? "agent" : "owner",
      dueAt,
      openLoopIds: followUp ? yield* openLoopIds : [],
      sourceEventId: `${seedEventId}-run-${DateTime.formatIso(dueAt)}`,
    });
    if (run === "reminder") {
      yield* setAnHourAgo(schedule.scheduleId);
    }
    return {
      scheduleId: schedule.scheduleId,
    } satisfies BackgroundRunResponse;
  }
);
